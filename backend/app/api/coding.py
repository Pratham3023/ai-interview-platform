"""
Coding Evaluation API Routes
Handles Judge0 code submission and result retrieval.
"""

from fastapi import APIRouter, Depends, HTTPException
from motor.motor_asyncio import AsyncIOMotorDatabase

from app.database import get_mongo_db
from app.api.auth import get_current_user
from app.services.piston_service import piston_service
from app.schemas import CodeSubmitRequest, CodeSubmitResponse

router = APIRouter(prefix="/api/coding", tags=["coding"])


@router.post("/submit", response_model=CodeSubmitResponse)
async def submit_code(
    data: CodeSubmitRequest,
    db: AsyncIOMotorDatabase = Depends(get_mongo_db),
    current_user=Depends(get_current_user),
):
    """
    Run code against the question's visible (sample) test cases.
    Nothing is scored here; the final grade uses visible + hidden tests on submit.
    """
    # Validate session ownership
    session = await db.sessions.find_one(
        {"_id": data.session_id, "user_id": current_user["_id"]}
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    # Get language name from ID if numeric, else use as-is
    language = str(data.language_id)

    q_doc = await db.questions.find_one({"_id": data.question_id}) or {}

    # "Run code" checks the visible test cases only. Hidden test cases are used
    # when the candidate submits the coding round (see interview batch-answers).
    result = await piston_service.evaluate_test_cases(
        source_code=data.code,
        language=language,
        test_cases=q_doc.get("test_cases", []),
        method_name=q_doc.get("method_name"),
        compare=q_doc.get("compare", "exact"),
        arg_types=q_doc.get("arg_types"),
        return_type=q_doc.get("return_type"),
        include_hidden=False,
    )

    coding_score = piston_service.calculate_coding_score(result)

    return CodeSubmitResponse(
        status=result["verdict"],
        stdout=result.get("stdout", ""),
        stderr=result.get("stderr", ""),
        compile_output=result.get("compile_output", ""),
        time=result.get("time"),
        memory=result.get("memory"),
        coding_score=coding_score,
        test_results=result.get("test_results", []),
        message=(
            f"Passed {result.get('passed', 0)} of {result.get('total', 0)} sample tests. "
            "Hidden tests run when you submit."
            if "total" in result else
            f"Code {'executed successfully' if result.get('accepted') else 'had errors'}."
        ),
    )


@router.get("/languages")
async def get_languages():
    """Return supported programming languages for the frontend dropdown."""
    return await piston_service.get_languages()
