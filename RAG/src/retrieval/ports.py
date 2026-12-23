"""Các cổng (ports) của Retrieval Engine.

Mỗi cổng là một Protocol: đủ để mock trong test và thay implementation,
không cần cơ chế đăng ký hay DI container.
"""

from typing import Protocol, Sequence

from src.retrieval.types import Chunk


class QueryTransformer(Protocol):
    """Đổi query trước khi embed. Bước 2 (cross-lingual) cắm vào đây."""
    def __call__(self, query: str) -> str: ...

# Adapter hf_embedder.py cắm vào cổng này.
class Embedder(Protocol):
    """Chuyển đổi query thành chuỗi vector mang ngữ nghĩa"""
    def embed_query(self, query: str) -> list[float]: ...

# Adapter pgvector_store.py cắm vào cổng này.
class ChunkStore(Protocol):
    """Cổng giao tiếp với CSDL, lưu trữ chunk và tìm kiếm vector."""
    def search(
        self, vector: list[float], *, user_id: str, limit: int
    ) -> list[Chunk]:
        """Trả tối đa `limit` chunk gần nhất với `vector`, đã lọc theo `user_id`."""
        ...

# Adapter pg_corpus_stats.py cắm vào cổng này.
class CorpusStats(Protocol):
    """Tra cứu thống kê tần suất từ vựng"""
    def df(self, user_id: str, token: str) -> int:
        """Số chunk của user chứa `token`. Toàn corpus, không phải trong ứng viên."""
        ...

    def n_docs(self, user_id: str) -> int:
        """Số chunk của user. Toàn corpus, không phải trong ứng viên."""
        ...

    def invalidate(self, user_id: str) -> None:
        """Xoá cache của user. Bắt buộc phải gọi sau khi corpus thay đổi."""
        ...
