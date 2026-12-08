"""
Gemini AI Service — Modular LLM Client

Provider: Google Gemini 2.5 Flash (configurable via GEMINI_MODEL env var)
All LLM calls go through this single module, making it easy to swap providers.
"""

import logging
import json
import re
from typing import Optional, List, Dict, Any

import google.generativeai as genai

from app.config import settings

logger = logging.getLogger(__name__)


class GeminiService:
    """
    Modular Gemini client.
    All calls are async-compatible via run_in_executor wrapping.
    """

    def __init__(self):
        self._initialized = False

    def _ensure_init(self):
        if not self._initialized:
            if not settings.GEMINI_API_KEY:
                logger.warning("GEMINI_API_KEY not set — AI features degraded")
                return
            try:
                genai.configure(api_key=settings.GEMINI_API_KEY, transport="rest")
            except Exception:
                genai.configure(api_key=settings.GEMINI_API_KEY)
            self._model = genai.GenerativeModel(settings.GEMINI_MODEL)
            self._initialized = True

    def _call(self, prompt: str, models: Optional[List[str]] = None) -> str:
        """Synchronous Gemini call (wrapped async in callers)."""
        self._ensure_init()
        if not self._initialized:
            return ""
        
        # Candidate models to try in sequence
        candidate_models = models or [settings.GEMINI_MODEL, "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.6-flash"]
        tried = set()
        for model_name in candidate_models:
            if model_name in tried:
                continue
            tried.add(model_name)
            try:
                m = genai.GenerativeModel(model_name)
                response = m.generate_content(prompt)
                if response and hasattr(response, "text") and response.text:
                    return response.text.strip()
            except Exception as e:
                logger.warning("Gemini model %s failed: %s", model_name, e)
                continue
        logger.error("All Gemini candidate models failed to generate content.")
        return ""

    # ── Follow-up Question Generation ────────────────────────────────────────

    async def generate_followup_question(
        self,
        original_question: str,
        candidate_answer: str,
        missed_keywords: List[str],
        topic: str,
    ) -> str:
        """
        Generate a targeted follow-up probing the missed concepts.
        Returns a single follow-up question string.
        """
        if not missed_keywords:
            return ""

        prompt = f"""You are an experienced technical interviewer.

The candidate was asked:
"{original_question}"

Their answer was:
"{candidate_answer}"

The answer was missing these important concepts: {', '.join(missed_keywords)}

Generate ONE concise follow-up question that specifically targets the missing concepts.
The question should feel natural and conversational, like a real interviewer would ask.
Only return the question text — no explanations, no numbering, no quotes.
Topic: {topic}"""

        import asyncio
        loop = asyncio.get_event_loop()
        try:
            result = await asyncio.wait_for(
                loop.run_in_executor(None, self._call, prompt),
                timeout=30.0,
            )
        except asyncio.TimeoutError:
            logger.warning("Gemini follow-up generation timed out")
            result = ""
        # Clean up any surrounding quotes
        return result.strip('"\'').strip() or f"Can you explain more about {', '.join(missed_keywords[:2])} in {topic}?"

    # ── Adaptive (Deep-Dive) Question Generation ────────────────────────────

    async def generate_adaptive_question(
        self,
        job_role: str,
        topics: List[str],
        difficulty: str,
        history: List[Dict[str, Any]],
        timeout: float = 20.0,
    ) -> Optional[Dict[str, Any]]:
        """
        Write the next Technical Deep-Dive question from the candidate's earlier
        deep-dive answers. Used only in the adaptive phase.

        history: [{"question", "answer", "score" (0-10), "missed_keywords"}, ...]
        Returns {"question", "topic", "difficulty", "expected_keywords", "ideal_answer"}
        or None when Gemini is unavailable or returns something unusable, so the
        caller can fall back to the question bank.
        """
        if not history:
            return None
        asked = "\n".join(f"- {h.get('question', '')}" for h in history)
        last = history[-1]
        transcript = "\n\n".join(
            f"Q{i + 1}: {h.get('question', '')}\n"
            f"Answer: {(h.get('answer') or '').strip()[:1200] or '(no answer)'}\n"
            f"Score: {h.get('score', 0)}/10; missing concepts: {', '.join(h.get('missed_keywords') or []) or 'none'}"
            for i, h in enumerate(history)
        )
        prompt = f"""You are a senior technical interviewer running the deep-dive round of a {job_role} interview.

Allowed topics: {', '.join(topics)}
Target difficulty for the next question: {difficulty}

The candidate's deep-dive so far:
{transcript}

Write the NEXT deep-dive question. Rules:
- Build on their answers: if the last answer ({last.get('score', 0)}/10) was weak or missed concepts, ask one follow-up on that gap; if it was strong, move on.
- Cover breadth: topics already used are {', '.join(dict.fromkeys(h.get('topic') or '' for h in history)) or 'none'}. Unless you are following up a weak answer, pick an allowed topic that has not been used yet.
- It must be a conceptual, open-ended question answerable in a few sentences of speech (no code to write, no multiple choice).
- Do not repeat or rephrase any question already asked:
{asked}
- Stay within the allowed topics and the target difficulty.

Return ONLY a JSON object, no markdown fences:
{{"question": "...", "topic": "<one of the allowed topics>", "difficulty": "easy|medium|hard",
  "expected_keywords": ["5 to 8 short key terms a strong answer would mention"],
  "ideal_answer": "a 2-4 sentence model answer"}}"""

        import asyncio
        loop = asyncio.get_event_loop()
        try:
            # The candidate is waiting for this question: use the fast model only
            fast = [settings.GEMINI_FAST_MODEL or settings.GEMINI_MODEL]
            raw = await asyncio.wait_for(loop.run_in_executor(None, self._call, prompt, fast), timeout=timeout)
        except asyncio.TimeoutError:
            logger.warning("Gemini adaptive question generation timed out after %.0fs", timeout)
            return None
        if not raw:
            return None
        try:
            match = re.search(r"\{.*\}", raw, re.DOTALL)
            data = json.loads(match.group()) if match else None
        except (json.JSONDecodeError, AttributeError):
            data = None
        if not isinstance(data, dict):
            logger.warning("Gemini adaptive question was not valid JSON")
            return None

        question = str(data.get("question", "")).strip().strip('"').strip()
        keywords = [str(k).strip().lower() for k in (data.get("expected_keywords") or []) if str(k).strip()]
        if len(question) < 15 or not keywords:
            logger.warning("Gemini adaptive question was incomplete")
            return None
        topic = str(data.get("topic", "")).strip()
        if topic not in topics:
            topic = history[-1].get("topic") or (topics[0] if topics else "General")
        diff = str(data.get("difficulty", difficulty)).lower().strip()
        if diff not in ("easy", "medium", "hard"):
            diff = difficulty
        return {
            "question": question,
            "topic": topic,
            "difficulty": diff,
            "expected_keywords": keywords[:10],
            "ideal_answer": str(data.get("ideal_answer", "")).strip(),
        }

    # ── Answer Evaluation ────────────────────────────────────────────────────

    async def evaluate_answer(
        self,
        question: str,
        answer: str,
        topic: str,
        expected_keywords: List[str],
    ) -> Dict[str, Any]:
        """
        Evaluate answer quality using Gemini. Returns structured JSON.
        Score: 0–10.
        """
        prompt = f"""You are a strict but fair technical interviewer evaluating a candidate's answer.

Question: "{question}"
Topic: {topic}
Expected key concepts: {', '.join(expected_keywords)}

Candidate's answer: "{answer}"

Evaluate the answer and return a JSON object with these exact fields:
{{
  "score": <number 0-10>,
  "relevance": <"high"|"medium"|"low">,
  "correctness": <"correct"|"partially_correct"|"incorrect">,
  "completeness": <"complete"|"partial"|"incomplete">,
  "clarity": <"clear"|"moderate"|"unclear">,
  "brief_feedback": "<one sentence feedback>",
  "key_concepts_covered": ["<concept1>", "<concept2>"],
  "key_concepts_missing": ["<concept1>", "<concept2>"]
}}

Return ONLY the JSON object, no other text."""

        import asyncio
        loop = asyncio.get_event_loop()
        try:
            raw = await asyncio.wait_for(
                loop.run_in_executor(None, self._call, prompt),
                timeout=30.0,
            )
        except asyncio.TimeoutError:
            logger.warning("Gemini answer evaluation timed out — using fallback")
            raw = ""

        try:
            # Extract JSON from response
            match = re.search(r"\{.*\}", raw, re.DOTALL)
            if match:
                return json.loads(match.group())
        except (json.JSONDecodeError, AttributeError):
            pass

        # Fallback
        return {
            "score": 5.0,
            "relevance": "medium",
            "correctness": "partially_correct",
            "completeness": "partial",
            "clarity": "moderate",
            "brief_feedback": "Unable to evaluate — please try again.",
            "key_concepts_covered": [],
            "key_concepts_missing": expected_keywords,
        }

    # ── AI Feedback Report ───────────────────────────────────────────────────

    async def generate_feedback_report(
        self,
        session_data: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Generate a comprehensive, personalized feedback report from session data.
        """
        topic_scores = session_data.get("topic_scores", {})
        weak_topics = session_data.get("weak_topics", [])
        strong_topics = session_data.get("strong_topics", [])
        overall_score = session_data.get("overall_score", 0)
        job_role = session_data.get("job_role", "Software Engineer")
        answers_summary = session_data.get("answers_summary", [])

        prompt = f"""You are an expert career coach generating a personalized interview feedback report.

Candidate applied for: {job_role}
Overall Score: {overall_score:.1f}/100

Topic Performance:
{json.dumps(topic_scores, indent=2)}

Strong Topics: {', '.join(strong_topics) if strong_topics else 'None identified'}
Weak Topics: {', '.join(weak_topics) if weak_topics else 'None identified'}

Answer highlights:
{json.dumps(answers_summary[:5], indent=2)}

Generate a personalized feedback report as a JSON object with these exact fields:
{{
  "overall_summary": "<2-3 sentence overall assessment>",
  "strengths": ["<strength1>", "<strength2>", "<strength3>"],
  "weaknesses": ["<weakness1>", "<weakness2>", "<weakness3>"],
  "technical_feedback": "<2-3 sentences about technical performance>",
  "communication_feedback": "<1-2 sentences about communication>",
  "improvement_suggestions": [
    "<specific actionable suggestion 1>",
    "<specific actionable suggestion 2>",
    "<specific actionable suggestion 3>",
    "<specific actionable suggestion 4>"
  ]
}}

Make the feedback specific to the actual data — avoid generic statements.
Return ONLY the JSON object."""

        import asyncio
        loop = asyncio.get_event_loop()
        try:
            raw = await asyncio.wait_for(
                loop.run_in_executor(None, self._call, prompt),
                timeout=30.0,
            )
        except asyncio.TimeoutError:
            logger.warning("Gemini feedback generation timed out — using fallback")
            raw = ""

        try:
            match = re.search(r"\{.*\}", raw, re.DOTALL)
            if match:
                return json.loads(match.group())
        except (json.JSONDecodeError, AttributeError):
            pass

        return self._default_feedback(weak_topics, strong_topics, overall_score)

    # ── Roadmap Text Enhancement ─────────────────────────────────────────────

    async def enhance_roadmap_task(self, topic: str, week: int, focus: str) -> str:
        """Generate a natural language description for a roadmap week."""
        prompt = f"""In 1-2 sentences, describe what a student should accomplish in Week {week} 
        when studying {topic} (focus: {focus}). Be specific and actionable. 
        No bullet points — just natural text."""

        import asyncio
        loop = asyncio.get_event_loop()
        try:
            return await asyncio.wait_for(
                loop.run_in_executor(None, self._call, prompt),
                timeout=30.0,
            )
        except asyncio.TimeoutError:
            logger.warning("Gemini roadmap task generation timed out")
            return ""

    def _default_feedback(self, weak: List[str], strong: List[str], score: float) -> Dict[str, Any]:
        return {
            "overall_summary": f"The candidate achieved an overall score of {score:.1f}/100. "
                               f"{'Performance was strong overall.' if score >= 70 else 'There is significant room for improvement.'}",
            "strengths": [f"Demonstrated knowledge in {t}" for t in (strong[:3] or ["General CS concepts"])],
            "weaknesses": [f"Needs improvement in {t}" for t in (weak[:3] or ["To be determined"])],
            "technical_feedback": "Technical responses showed varying levels of depth across topics.",
            "communication_feedback": "Communication was adequate for the session.",
            "improvement_suggestions": [
                f"Focus on strengthening {weak[0]}" if weak else "Review core CS fundamentals",
                "Practice explaining concepts clearly and concisely",
                "Work through coding problems daily",
                "Review missed keywords in each topic",
            ],
        }


# Singleton
gemini_service = GeminiService()
