"""Adapter PGVector cho cổng ChunkStore."""

import hashlib

from src.retrieval.types import Chunk


class PgVectorStore:
    def __init__(self, vectorstore) -> None:
        self._vs = vectorstore

    def search(self, vector: list[float], *, user_id: str, limit: int) -> list[Chunk]:
        pairs = self._vs.similarity_search_with_score_by_vector(
            vector, k=limit, filter={"user_id": user_id}
        )

        chunks: list[Chunk] = []
        for document, distance in pairs:
            text = document.page_content
            chunks.append(
                Chunk(
                    text=text,
                    source=str(document.metadata.get("file_name", "")),
                    chunk_id=hashlib.sha1(text.encode("utf-8")).hexdigest()[:12],
                    # PGVector trả khoảng cách cosine (nhỏ = gần); đổi về
                    # similarity để `score` có nghĩa "cao = tốt" như trước.
                    score=1.0 - float(distance),
                )
            )
        return chunks
