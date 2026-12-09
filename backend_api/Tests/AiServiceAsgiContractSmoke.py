"""Exercise the local AI HTTP contract with synthetic text and stubbed LLM replies.

Run from the repository root with:
    python backend_api/Tests/AiServiceAsgiContractSmoke.py

This tests the real FastAPI routes but does not validate an actual AI model.
"""

import importlib.util
import json
import os
import sys
import tempfile
import types
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

pdf_parser = "INSTALLED"
if importlib.util.find_spec("pypdf") is None:
    # LCMS indexes extracted UTF-8 text. PDF ingestion is outside this test.
    pdf_parser = "STUB_MISSING_PYPDF"
    pdf_module = types.ModuleType("pypdf")

    def unavailable_pdf_reader(*_args, **_kwargs):
        raise RuntimeError("PDF parsing is unavailable in this test process")

    pdf_module.PdfReader = unavailable_pdf_reader
    sys.modules["pypdf"] = pdf_module


with tempfile.TemporaryDirectory(prefix="ictu-ai-contract-") as upload_dir:
    os.environ["AI_UPLOAD_DIR"] = upload_dir

    from fastapi.testclient import TestClient

    from ai_service.app import evaluator, generator
    from ai_service.app.main import app
    from ai_service.app.rag_engine import doc_store

    async def valid_questions(*_args, **_kwargs):
        return json.dumps([
            {
                "type": "mcq",
                "question": "Thuật toán nào dùng heuristic?",
                "option_a": "BFS",
                "option_b": "DFS",
                "option_c": "A*",
                "option_d": "Dijkstra",
                "correct_option": "C",
                "explanation": "A* dùng heuristic",
                "difficulty": "Easy",
                "clo_code": "CLO2",
            },
            {
                "type": "essay",
                "question": "Phân tích heuristic trong A*.",
                "key_points": "2 điểm khái niệm, 4 điểm công thức, 4 điểm ví dụ",
                "difficulty": "Medium",
                "clo_code": "CLO2",
            },
        ], ensure_ascii=False)

    async def no_model_reply(*_args, **_kwargs):
        return None

    async def valid_grade(*_args, **_kwargs):
        return '{"score":8.5,"ai_feedback":"Đạt mục tiêu."}'

    async def invalid_grade(*_args, **_kwargs):
        return '{"score":11,"ai_feedback":"Ngoài thang điểm."}'

    generator.query_llm = valid_questions
    client = TestClient(app)

    root = client.get("/")
    assert root.status_code == 200 and root.json()["version"] == "1.0.0", root.text

    upload = client.post(
        "/api/ai/upload-document",
        files={"file": ("lesson.txt", b"A star search uses heuristic functions.", "text/plain")},
    )
    assert upload.status_code == 200 and upload.json()["success"], upload.text
    ai_doc_id = upload.json()["document_id"]
    assert len(ai_doc_id) == 8 and upload.json()["chunks_count"] == 1

    request = {
        "subject": "AI",
        "document_id": ai_doc_id,
        "num_mcq": 1,
        "num_essay": 1,
        "clo_distribution": "CLO2",
    }
    generated = client.post("/api/ai/generate-questions", json=request)
    assert generated.status_code == 200, generated.text
    questions = generated.json()["questions"]
    assert len(questions) == 2
    mcq = next(q for q in questions if q["type"] == "mcq")
    essay = next(q for q in questions if q["type"] == "essay")
    assert all(mcq["option_" + letter] for letter in "abcd")
    assert mcq["correct_option"] == "C" and essay["key_points"]
    assert all(q["clo_code"] == "CLO2" and q["source"] == "ai" for q in questions)

    doc_store.documents.clear()
    recovered = client.post("/api/ai/generate-questions", json=request)
    assert recovered.status_code == 200 and recovered.json()["total_questions"] == 2

    missing = client.post("/api/ai/generate-questions", json={**request, "document_id": "deadbeef"})
    assert missing.status_code == 404, missing.text

    generator.query_llm = no_model_reply
    no_questions = client.post("/api/ai/generate-questions", json=request)
    assert no_questions.status_code == 200 and no_questions.json()["total_questions"] == 0

    grading_request = {
        "question_text": "Heuristic là gì?",
        "key_points": "A* và h(n)",
        "student_answer": "Heuristic ước lượng chi phí còn lại và hướng dẫn tìm kiếm A*.",
        "subject": "AI",
    }
    evaluator.query_llm = valid_grade
    graded = client.post("/api/ai/grade-submission", json=grading_request)
    assert graded.status_code == 200 and graded.json()["score"] == 8.5
    assert graded.json()["source"] == "ai"

    evaluator.query_llm = invalid_grade
    rejected = client.post("/api/ai/grade-submission", json=grading_request)
    assert rejected.status_code == 200 and rejected.json()["source"] == "heuristic"

print("FASTAPI_TEXT_CONTRACT_PASS=8")
print(f"FASTAPI_TEST_PDF_PARSER={pdf_parser}")
print("FASTAPI_TEST_MODEL=STUB_NO_LIVE_LLM")
