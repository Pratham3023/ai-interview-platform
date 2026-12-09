"""
Piston API Code Execution Service

Replaces Judge0 to provide 100% free code execution without API keys.
Public Endpoint: https://emacs.piston.rs/api/v2/execute
"""

import sys
import json
import math
import httpx
import asyncio
import logging
from typing import Dict, Any, List, Optional

from app.config import settings

logger = logging.getLogger(__name__)

# ── Language Map for Frontend Compatibility ────────────────────────────────────
# Map Judge0 IDs to Piston language names for seamless frontend transition
LANGUAGE_MAP: Dict[str, str] = {
    "python": "python",
    "71": "python",    # Judge0 Python ID
    "java": "java",
    "62": "java",      # Judge0 Java ID
    "c++": "cpp",
    "54": "cpp",       # Judge0 C++ ID
    "c": "c",
    "50": "c",         # Judge0 C ID
    "javascript": "javascript",
    "63": "javascript",# Judge0 JS ID
    "typescript": "typescript",
    "74": "typescript",# Judge0 TS ID
    "rust": "rust",
    "73": "rust",      # Judge0 Rust ID
}


# Max wall-clock seconds for one test-case run
EXEC_TIMEOUT_SECONDS = 5

# Runs the candidate's code, calls their function with the JSON args from stdin,
# and prints the JSON result. Supports a top-level function or a LeetCode-style
# `class Solution`. Linked lists and binary trees are passed as Python lists in
# test cases and converted here.
_HARNESS_PRELUDE = '''import sys
import json
from typing import *


class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next


class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


def __to_linked_list(values):
    head = None
    for v in reversed(values or []):
        head = ListNode(v, head)
    return head


def __to_tree(values):
    if not values or values[0] is None:
        return None
    root = TreeNode(values[0])
    queue, i = [root], 1
    while queue and i < len(values):
        node = queue.pop(0)
        if i < len(values) and values[i] is not None:
            node.left = TreeNode(values[i]); queue.append(node.left)
        i += 1
        if i < len(values) and values[i] is not None:
            node.right = TreeNode(values[i]); queue.append(node.right)
        i += 1
    return root


def __to_jsonable(value, kind=None):
    if kind == "linked_list":
        out = []
        while value is not None:
            out.append(value.val)
            value = value.next
        return out
    if hasattr(value, "tolist"):          # numpy arrays / scalars
        value = value.tolist()
    if isinstance(value, (list, tuple)):
        return [__to_jsonable(v) for v in value]
    return value

'''

_HARNESS_MAIN = '''

if __name__ == "__main__":
    __args = json.loads(sys.stdin.read() or "[]")
    __kinds = {arg_types!r}
    for __i, __k in enumerate(__kinds):
        if __i < len(__args):
            if __k == "linked_list":
                __args[__i] = __to_linked_list(__args[__i])
            elif __k == "tree":
                __args[__i] = __to_tree(__args[__i])
    if "Solution" in globals():
        __fn = getattr(Solution(), {method!r})
    elif {method!r} in globals():
        __fn = globals()[{method!r}]
    else:
        print("Function '{method}' was not found. Keep the function name from the starter code.", file=sys.stderr)
        sys.exit(1)
    __result = __fn(*__args)
    print()
    print(json.dumps(__to_jsonable(__result, {return_type!r})))
'''


def _build_python_harness(source_code: str, method_name: str, arg_types, return_type) -> str:
    return (
        _HARNESS_PRELUDE
        + source_code
        + _HARNESS_MAIN.format(method=method_name, arg_types=list(arg_types), return_type=return_type)
    )


def _floats_match(a, b, tol: float = 1e-6) -> bool:
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_floats_match(x, y, tol) for x, y in zip(a, b))
    if isinstance(a, bool) or isinstance(b, bool):
        return a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return math.isclose(a, b, rel_tol=tol, abs_tol=tol)
    return a == b


def _outputs_match(got, expected, compare: str = "exact") -> bool:
    """Compare a candidate's output with the expected output."""
    if compare == "float":
        return _floats_match(got, expected)
    if compare == "sorted":
        if isinstance(got, list) and isinstance(expected, list):
            try:
                return sorted(got) == sorted(expected)
            except TypeError:
                return False
        return got == expected
    return got == expected



class PistonService:
    """
    Modular Piston API client.
    Submits code, returns structured verdict mirroring the Judge0 interface.
    """

    def __init__(self):
        self.base_url = settings.PISTON_API_URL.rstrip("/")
        self.timeout = 15.0  # Piston usually executes fast
        self._headers = {
            "content-type": "application/json",
        }

    def _resolve_language(self, language: str) -> str:
        """Resolve a language name or Judge0 ID to a Piston language name."""
        lang_lower = str(language).lower().strip()
        return LANGUAGE_MAP.get(lang_lower, "python")

    async def submit_and_wait(
        self,
        source_code: str,
        language: str,
        stdin: str = "",
        expected_output: str = "",
    ) -> Dict[str, Any]:
        """
        Submit code to local subprocess instead of Piston API since it's down.
        Return a Judge0-compatible result structure.
        """
        piston_lang = self._resolve_language(language)

        # Check if code is empty or just comments
        lines = [line.strip() for line in source_code.splitlines()]
        code_lines = [line for line in lines if line and not line.startswith(('#', '//', '/*'))]
        if not code_lines:
            return {
                "status_id": 6,
                "status": "Compilation Error",
                "verdict": "Error",
                "stdout": "",
                "stderr": "No code provided to execute.",
                "compile_output": "Please write your solution in the editor before running.",
                "time": "0.00",
                "memory": "0",
                "language_id": language,
                "accepted": False,
            }

        if piston_lang == 'python':
            # Run in a worker thread with subprocess.run instead of
            # asyncio.create_subprocess_exec: on Windows, uvicorn --reload uses a
            # selector event loop that cannot start subprocesses (NotImplementedError).
            return await asyncio.to_thread(self._run_python, source_code, stdin, language)

        # Other languages are not executed yet. Never report them as Accepted.
        result = self._error_result(
            f"{piston_lang} is not supported yet. Please write your solution in Python."
        )
        result["language_id"] = language
        return result

    def _run_python(self, source_code: str, stdin: str, language: str) -> Dict[str, Any]:
        """Run Python code in a child process with a time limit (blocking; call via a thread)."""
        import os
        import subprocess
        import tempfile

        fd, temp_filename = tempfile.mkstemp(suffix=".py")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(source_code)
            env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1"}
            try:
                proc = subprocess.run(
                    [sys.executable, temp_filename],
                    input=(stdin or "").encode("utf-8"),
                    capture_output=True,
                    timeout=EXEC_TIMEOUT_SECONDS,
                    env=env,
                )
            except subprocess.TimeoutExpired:
                return {
                    "status_id": 5,
                    "status": "Time Limit Exceeded",
                    "verdict": "Time Limit Exceeded",
                    "stdout": "",
                    "stderr": f"Time limit exceeded ({EXEC_TIMEOUT_SECONDS}s). Check for infinite loops.",
                    "compile_output": "",
                    "time": None,
                    "memory": None,
                    "language_id": language,
                    "accepted": False,
                }
            except Exception as e:  # e.g. interpreter could not start
                logger.exception("Failed to run candidate code")
                result = self._error_result(f"Could not run code: {e}")
                result["language_id"] = language
                return result

            stdout = proc.stdout.decode("utf-8", errors="replace")
            stderr = proc.stderr.decode("utf-8", errors="replace")
            # Show only the candidate-relevant part of a traceback (hide temp paths)
            stderr = stderr.replace(temp_filename, "solution.py")
            accepted = proc.returncode == 0
            return {
                "status_id": 3 if accepted else 7,
                "status": "Accepted" if accepted else "Runtime Error",
                "verdict": "Accepted" if accepted else "Runtime Error",
                "stdout": stdout if stdout else "Code executed successfully (No output).",
                "stderr": stderr,
                "compile_output": "",
                "time": None,
                "memory": None,
                "language_id": language,
                "accepted": accepted,
            }
        finally:
            try:
                os.remove(temp_filename)
            except OSError:
                pass

    def _parse_result(self, raw: Dict[str, Any], language: str) -> Dict[str, Any]:
        """
        Parse Piston's response into a structure that the rest of our app understands.
        Piston returns `run` and `compile` objects with `stdout`, `stderr`, and `code` (exit code).
        """
        compile_stage = raw.get("compile", {})
        run_stage = raw.get("run", {})
        
        compile_stderr = compile_stage.get("stderr", "")
        compile_code = compile_stage.get("code", 0)
        
        run_stdout = run_stage.get("stdout", "")
        run_stderr = run_stage.get("stderr", "")
        run_code = run_stage.get("code", 0)
        
        # Determine Verdict
        if compile_code != 0 and compile_stderr:
            status_id = 6  # Compilation Error
            status_desc = "Compilation Error"
        elif run_code != 0:
            status_id = 7  # Runtime Error
            status_desc = "Runtime Error"
        else:
            status_id = 3  # Accepted / Finished running
            status_desc = "Accepted"
            
        return {
            "status_id": status_id,
            "status": status_desc,
            "verdict": status_desc,
            "stdout": run_stdout,
            "stderr": run_stderr,
            "compile_output": compile_stderr,
            "time": None,     # Piston doesn't easily expose this in standard format
            "memory": None,   # Piston doesn't easily expose this
            "language_id": language,
            "accepted": status_id == 3,
        }

    def _error_result(self, message: str) -> Dict[str, Any]:
        return {
            "status_id": -1,
            "status": "Error",
            "verdict": message,
            "stdout": "",
            "stderr": message,
            "compile_output": "",
            "time": None,
            "memory": None,
            "language_id": "unknown",
            "accepted": False,
        }

    # ── Test-case grading ──────────────────────────────────────────────────────

    async def evaluate_test_cases(
        self,
        source_code: str,
        language: str,
        test_cases: List[Dict],
        method_name: Optional[str] = None,
        compare: str = "exact",
        arg_types: Optional[List[Optional[str]]] = None,
        return_type: Optional[str] = None,
        include_hidden: bool = True,
    ) -> Dict[str, Any]:
        """
        Run the candidate's function against each test case and grade the output.

        Test case shape: {"input_args": [...], "expected_output": ..., "hidden": bool}
        - Visible cases are shown to the candidate (input, expected, actual output).
        - Hidden cases are only reported as passed/failed, never their data.
        - include_hidden=False is the "Run code" mode: visible cases only.
        Score = passed / total * 10.
        """
        if not test_cases or not method_name:
            # Nothing to grade against: just check that the code runs.
            return await self.submit_and_wait(source_code, language, "")

        if self._resolve_language(language) != "python":
            return self._error_result(
                "Only Python is supported for graded coding questions right now."
            )

        cases = [tc for tc in test_cases if include_hidden or not tc.get("hidden")]
        harness = _build_python_harness(source_code, method_name, arg_types or [], return_type)

        results: List[Dict[str, Any]] = []
        lines: List[str] = []
        visible_no = hidden_no = 0
        first_error: Optional[Dict[str, Any]] = None
        timed_out = False

        for tc in cases:
            hidden = bool(tc.get("hidden"))
            if hidden:
                hidden_no += 1
                label = f"Hidden test {hidden_no}"
            else:
                visible_no += 1
                label = f"Test case {visible_no}"

            if timed_out:
                # One time-out is enough: don't make the candidate wait 5s per test.
                res = {"accepted": False, "verdict": "Time Limit Exceeded",
                       "stderr": "Skipped after an earlier test hit the time limit."}
            else:
                res = await self.submit_and_wait(
                    source_code=harness,
                    language="python",
                    stdin=json.dumps(tc.get("input_args", [])),
                )
                timed_out = res.get("verdict") == "Time Limit Exceeded"
            expected = tc.get("expected_output")
            got_raw = (res.get("stdout") or "").strip().splitlines()
            got_line = got_raw[-1] if got_raw else ""

            if not res.get("accepted"):
                passed = False
                err = (res.get("stderr") or res.get("verdict") or "Error").strip()
                first_error = first_error or res
                detail = err.splitlines()[-1] if err else res.get("verdict", "Error")
                got_display = None
                ran = False
            else:
                try:
                    got = json.loads(got_line)
                except Exception:
                    got = got_line
                passed = _outputs_match(got, expected, compare)
                detail = ""
                got_display = got
                ran = True

            results.append({
                "label": label,
                "hidden": hidden,
                "passed": passed,
                # Never expose hidden inputs/expected outputs to the candidate
                "input": None if hidden else tc.get("input_args"),
                "expected": None if hidden else expected,
                "got": None if hidden else got_display,
                "error": None if hidden else (detail or None),
            })

            if hidden:
                lines.append(f"{label}: {'Passed' if passed else 'Failed'}")
            elif passed:
                lines.append(f"{label}: Passed")
            elif not ran:
                lines.append(f"{label}: Error\n  {detail}")
            else:
                lines.append(
                    f"{label}: Failed\n  Input: {json.dumps(tc.get('input_args'))}"
                    f"\n  Expected: {json.dumps(expected)}\n  Got: {json.dumps(got_display)}"
                )

        total = len(results)
        passed_count = sum(r["passed"] for r in results)
        hidden_total = sum(r["hidden"] for r in results)
        hidden_passed = sum(r["passed"] for r in results if r["hidden"])
        accepted = total > 0 and passed_count == total

        if accepted:
            verdict = "Accepted"
        elif first_error and passed_count == 0:
            verdict = first_error.get("verdict", "Runtime Error")
        else:
            verdict = "Wrong Answer"

        summary = f"Passed {passed_count} of {total} tests"
        if hidden_total:
            summary += f" ({hidden_passed} of {hidden_total} hidden)"

        return {
            "verdict": verdict,
            "status": verdict,
            "stdout": summary + "\n\n" + "\n".join(lines),
            "stderr": "",
            "compile_output": "",
            "accepted": accepted,
            "score": round(passed_count / total * 10, 1) if total else 0.0,
            "passed": passed_count,
            "total": total,
            "hidden_passed": hidden_passed,
            "hidden_total": hidden_total,
            "test_results": results,
        }

    def calculate_coding_score(self, result: Dict[str, Any]) -> float:
        """
        Convert verdict to a 0–10 coding score.
        """
        if "score" in result:
            return result["score"]
            
        status_id = result.get("status_id", -1)

        if status_id == 3:
            return 10.0   # Accepted
        elif status_id == 6:
            return 0.0    # Compilation Error
        elif status_id == 7:
            return 2.0    # Runtime Error
            
        return 0.0

    async def get_languages(self) -> List[Dict[str, Any]]:
        """
        Return a static list of supported languages for the frontend.
        """
        return [
            {"id": "python", "name": "Python"},
            {"id": "java", "name": "Java"},
            {"id": "cpp", "name": "C++"},
            {"id": "c", "name": "C"},
            {"id": "javascript", "name": "JavaScript"},
            {"id": "typescript", "name": "TypeScript"},
            {"id": "rust", "name": "Rust"},
        ]

# Singleton
piston_service = PistonService()
