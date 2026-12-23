"""Dựng chuỗi context cho prompt từ RetrievalResult.

Nằm ngoài package retrieval: engine trả dữ liệu có cấu trúc, tầng gọi quyết
định trình bày thế nào cho LLM.
"""

from src.retrieval.types import RetrievalResult


def format_context(result: RetrievalResult) -> str:
    if not result.chunks:
        return "(Không tìm thấy đoạn tài liệu nào liên quan.)"

    return "\n\n".join(
        f"[{chunk.rank}] {chunk.source}\n{chunk.text}" for chunk in result.chunks
    )
