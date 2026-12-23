"""
Thống kê tần suất tài liệu (df) — phần lõi, pure, test được không cần DB.

File stats này để định nghĩa DF và tính toán df từ văn bản, không phụ thuộc vào DB hay retrieval engine.
"""

from dataclasses import dataclass
from typing import Mapping, Sequence

from src.retrieval.text import tokenize


@dataclass(frozen=True)
class DocumentFrequency:
    counts: Mapping[str, int]
    n_docs: int

    # Hàm trả về tần suất tài liệu (df) của một token, nếu token không có trong counts thì trả về 0.
    def df(self, token: str) -> int:
        return self.counts.get(token, 0)

# Hàm tính toán tần suất tài liệu (df) từ một danh sách văn bản (texts).
def df_from_texts(texts: Sequence[str]) -> DocumentFrequency:
    """df = số chunk chứa token (không phải số lần xuất hiện).

    Dùng `set(tokenize(...))` để một chunk chứa "hà" 50 lần vẫn chỉ tính 1 —
    nếu đếm theo lần xuất hiện thì df bị thổi phồng và không còn là IDF.
    """
    counts: dict[str, int] = {}
    n_docs = 0

    # Cứ mỗi văn bản trong texts, tăng n_docs lên 1 và đếm số lượng token duy nhất xuất hiện trong văn bản đó.
    for text in texts:
        n_docs += 1
        for token in set(tokenize(text)):
            counts[token] = counts.get(token, 0) + 1

    return DocumentFrequency(counts=counts, n_docs=n_docs)
