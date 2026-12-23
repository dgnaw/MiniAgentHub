"""Adapter cho cổng Embedder: dùng lại đúng model PGVector đang giữ.

Không tạo HuggingFaceEmbeddings thứ hai — bge-m3 nặng, load hai lần là lãng phí
RAM và thời gian khởi động.
"""


class HuggingFaceEmbedder:
    def __init__(self, embeddings) -> None:
        self._embeddings = embeddings

    def embed_query(self, query: str) -> list[float]:
        return self._embeddings.embed_query(query)
