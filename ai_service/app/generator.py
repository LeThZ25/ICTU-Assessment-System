import re
import json
from typing import List, Dict, Any
from .rag_engine import doc_store
from .llm_client import query_llm

class QuestionGenerator:
    async def generate_questions(
        self, 
        doc_id: str, 
        subject: str, 
        num_mcq: int = 5, 
        num_essay: int = 1,
        difficulty: str = "Medium",
        topic_focus: str = "",
        clo_distribution: str = ""
    ) -> List[Dict[str, Any]]:
        # Retrieve context from doc
        doc = doc_store.documents.get(doc_id)
        chunks = doc.get("chunks", []) if doc else []
        text_sample = ""
        if chunks:
            text_sample = " ".join([c["text"] for c in chunks[:4]])[:1200]

        # Bloom mapping
        bloom_mapping = {
            "Easy": ("Nhận biết & Thông hiểu", "CLO1"),
            "Medium": ("Vận dụng", "CLO2"),
            "Hard": ("Vận dụng cao & Phân tích", "CLO3")
        }
        bloom_level, default_clo = bloom_mapping.get(difficulty, ("Vận dụng", "CLO2"))

        system_prompt = (
            "Bạn là chuyên gia khảo thí đại học môn CNTT. "
            "Ra đề thi gắn liền với chuẩn đầu ra (CLO) và thang Bloom. "
            "CHỈ trả về JSON array hợp lệ, không thêm bất kỳ văn bản giải thích nào."
        )

        user_prompt = f"""
Môn: {subject}. Thang Bloom: {bloom_level}. Chuẩn đầu ra: {clo_distribution or default_clo}.
Chủ đề trọng tâm: {topic_focus or subject}.
Mỗi câu dùng một mã CLO trong danh sách và phân bố đều các CLO được yêu cầu.
Tài liệu tham khảo: "{text_sample}"

Hãy tạo đúng {num_mcq} câu trắc nghiệm (mcq) và {num_essay} câu tự luận (essay) theo mẫu JSON:
[
  {{
    "type": "mcq",
    "question": "Nội dung câu hỏi?",
    "option_a": "Lựa chọn A",
    "option_b": "Lựa chọn B",
    "option_c": "Lựa chọn C",
    "option_d": "Lựa chọn D",
    "correct_option": "A",
    "explanation": "Giải thích ngắn gọn lý do đúng",
    "difficulty": "{difficulty}",
    "bloom_level": "{bloom_level}",
    "clo_code": "{default_clo}",
    "source": "ai"
  }},
  {{
    "type": "essay",
    "question": "Nội dung câu hỏi tự luận?",
    "key_points": "Barem chấm điểm chi tiết",
    "difficulty": "{difficulty}",
    "bloom_level": "{bloom_level}",
    "clo_code": "{default_clo}",
    "source": "ai"
  }}
]
"""
        # Sufficient tokens budget to prevent truncation
        raw_response = await query_llm(user_prompt, system_prompt=system_prompt, max_tokens=2500)
        parsed = self._safe_parse_json(raw_response) if raw_response else []
        valid = self._normalize_questions(parsed)
        requested_clos = {clo.strip().upper() for clo in clo_distribution.split(",") if clo.strip()}
        if requested_clos:
            valid = [q for q in valid if q["clo_code"] in requested_clos]
        mcq = [q for q in valid if q["type"] == "mcq"][:num_mcq]
        essays = [q for q in valid if q["type"] == "essay"][:num_essay]
        if doc_id:
            return mcq + essays
        fallback = self._generate_heuristic_questions(
            chunks, subject, num_mcq - len(mcq), num_essay - len(essays), difficulty)
        return mcq + essays + self._normalize_questions(fallback, source="bank")

    def _safe_parse_json(self, raw: str) -> List[Dict[str, Any]]:
        clean = raw.strip()
        if "```json" in clean:
            clean = clean.split("```json")[1].split("```")[0].strip()
        elif "```" in clean:
            clean = clean.split("```")[1].split("```")[0].strip()

        try:
            items = json.loads(clean)
            if isinstance(items, list):
                return items
        except Exception:
            pass

        # Try regex extraction of JSON objects
        extracted = []
        pattern = re.compile(r'\{[^{}]*"type"\s*:\s*"(?:mcq|essay)"[^{}]*\}', re.DOTALL)
        matches = pattern.findall(clean)
        for m in matches:
            try:
                obj = json.loads(m)
                extracted.append(obj)
            except Exception:
                continue

        return extracted

    def _normalize_questions(self, questions: List[Dict[str, Any]], source: str = "ai") -> List[Dict[str, Any]]:
        def text(row: Dict[str, Any], *keys: str) -> str:
            return next((row[k].strip() for k in keys if isinstance(row.get(k), str) and row[k].strip()), "")

        normalized = []
        seen = set()
        for row in questions:
            if not isinstance(row, dict):
                continue
            kind = text(row, "type").lower()
            question = text(row, "question", "QuestionText")
            if kind not in ("mcq", "essay") or not question or len(question) > 10000 or question.casefold() in seen:
                continue
            options = [text(row, f"option_{letter.lower()}", f"option_{letter}", f"Option{letter}")
                       for letter in "ABCD"]
            correct = text(row, "correct_option", "correct_Option", "CorrectOption").upper()
            key_points = text(row, "key_points", "KeyPoints")
            if kind == "mcq" and (not all(0 < len(option) <= 2000 for option in options) or
                                  len({option.casefold() for option in options}) != 4 or
                                  correct not in ("A", "B", "C", "D")):
                continue
            if kind == "essay" and not key_points:
                continue
            seen.add(question.casefold())
            normalized.append({
                "type": kind,
                "question": question,
                **{f"option_{letter}": option for letter, option in zip("abcd", options)},
                "correct_option": correct,
                "explanation": text(row, "explanation", "Explanation"),
                "key_points": key_points,
                "difficulty": text(row, "difficulty") or "Medium",
                "bloom_level": text(row, "bloom_level") or "Vận dụng",
                "clo_code": text(row, "clo_code").upper(),
                "source": source
            })
        return normalized

    def _generate_heuristic_questions(
        self, 
        chunks: List[Dict], 
        subject: str, 
        num_mcq: int, 
        num_essay: int, 
        difficulty: str
    ) -> List[Dict[str, Any]]:
        results = []
        bank_mcq = [
            {
                "q": f"Trong môn {subject}, mục tiêu cốt lõi của việc chuẩn hóa quan hệ cơ sở dữ liệu là gì?",
                "a": "Giảm thiểu sự dư thừa dữ liệu và đảm bảo tính toàn vẹn thông tin",
                "b": "Tăng tốc độ hiển thị giao diện người dùng",
                "c": "Tự động sao lưu dữ liệu lên đám mây hàng ngày",
                "d": "Chuyển đổi dữ liệu có cấu trúc sang phi cấu trúc",
                "correct": "A",
                "exp": "Chuẩn hóa dữ liệu (1NF-3NF) loại bỏ các dị thường thêm, xóa, sửa.",
                "clo": "CLO1",
                "bloom": "Thông hiểu"
            },
            {
                "q": "Giao thức kiểm soát tương thời nào đảm bảo tính khả tuần tự (serializability) trong hệ quản trị CSDL?",
                "a": "Two-Phase Locking (2PL)",
                "b": "Round Robin Scheduling",
                "c": "First-In First-Out (FIFO)",
                "d": "Greedy Search",
                "correct": "A",
                "exp": "Giao thức khóa 2 pha (2PL) bảo đảm lịch trình các giao dịch là khả tuần tự.",
                "clo": "CLO2",
                "bloom": "Vận dụng"
            },
            {
                "q": "Cơ chế nào được sử dụng để chống gian lận kiểm tra thi cử trực tuyến cấp hệ điều hành?",
                "a": "Low-level Keyboard Hook chặn chuyển đổi cửa sổ và vô hiệu hóa Clipboard",
                "b": "Tắt nguồn máy tính khi phát hiện vi phạm",
                "c": "Ghi âm môi trường xung quanh liên tục",
                "d": "Tự động tắt card mạng của phòng học",
                "correct": "A",
                "exp": "Ứng dụng kiểm tra an toàn chặn can thiệp phím tắt hệ thống và ngăn cản copy/paste.",
                "clo": "CLO2",
                "bloom": "Vận dụng"
            },
            {
                "q": "Giao thức nào cho phép truyền dữ liệu hai chiều thời gian thực giữa Web Server và Client?",
                "a": "WebSocket / SignalR",
                "b": "HTTP 1.0",
                "c": "FTP",
                "d": "SMTP",
                "correct": "A",
                "exp": "SignalR và WebSocket hỗ trợ kết nối full-duplex thời gian thực độ trễ thấp.",
                "clo": "CLO1",
                "bloom": "Nhận biết"
            },
            {
                "q": "Phương pháp RAG (Retrieval-Augmented Generation) giải quyết nhược điểm nào của mô hình ngôn ngữ lớn?",
                "a": "Giảm thiểu hiện tượng ảo giác (hallucination) bằng cách truy xuất tài liệu kiểm chứng",
                "b": "Tăng kích thước mạng nơ-ron lên gấp đôi",
                "c": "Tự động sửa lỗi phần cứng máy chủ",
                "d": "Xóa bỏ bộ nhớ đệm RAM",
                "correct": "A",
                "exp": "RAG kết hợp truy xuất tri thức từ tài liệu riêng nạp vào ngữ cảnh suy luận.",
                "clo": "CLO3",
                "bloom": "Vận dụng cao"
            }
        ]

        idx = 0
        while len(results) < num_mcq and idx < len(bank_mcq):
            item = bank_mcq[idx % len(bank_mcq)]
            results.append({
                "type": "mcq",
                "question": item["q"],
                "option_a": item["a"],
                "option_b": item["b"],
                "option_c": item["c"],
                "option_d": item["d"],
                "correct_option": item["correct"],
                "explanation": item["exp"],
                "difficulty": difficulty,
                "bloom_level": item["bloom"],
                "clo_code": item["clo"],
                "source": "bank"
            })
            idx += 1

        if num_essay > 0:
            results.append({
                "type": "essay",
                "question": f"Phân tích vai trò của Transaction và thuộc tính ACID trong các hệ quản trị cơ sở dữ liệu quan hệ môn {subject}.",
                "key_points": "Atomicity, Consistency, Isolation, Durability; đảm bảo tính toàn vẹn dữ liệu khi có sự cố hệ thống.",
                "difficulty": difficulty,
                "bloom_level": "Vận dụng cao & Phân tích",
                "clo_code": "CLO3",
                "source": "bank"
            })

        return results

question_generator = QuestionGenerator()
