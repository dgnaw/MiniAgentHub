"""Lắp ráp Retrieval Engine với cấu hình của app.

Đây là tầng DUY NHẤT được đọc `settings` và biết tới PGVector. Package
`src.retrieval` không biết gì về hai thứ đó, nên bê nguyên nó sang project
khác chỉ cần viết một file lắp ráp tương tự.
"""

from functools import lru_cache
import time

from src.config import settings
from src.ingestion import connect_to_pgvector
from src.retrieval.adapters.hf_embedder import HuggingFaceEmbedder
from src.retrieval.adapters.pg_corpus_stats import PostgresCorpusStats
from src.retrieval.adapters.pgvector_store import PgVectorStore
from src.retrieval.engine import RetrievalEngine
from src.retrieval.types import Chunk, RetrievalResult


@lru_cache(maxsize=1)
def _get_engine() -> RetrievalEngine:
    vectorstore = connect_to_pgvector()

    return RetrievalEngine(
        # Dùng lại embeddings PGVector đang giữ, không load bge-m3 lần hai.
        embedder=HuggingFaceEmbedder(vectorstore.embeddings),
        store=PgVectorStore(vectorstore),
        stats=PostgresCorpusStats.from_engine(vectorstore._engine),
        hybrid_enabled=settings.hybrid_enabled,
        max_df_ratio=settings.hybrid_max_df_ratio,
        rrf_k=settings.hybrid_rrf_k,
        digit_weight=settings.hybrid_digit_weight,
    )


def retrieve(
    query: str,
    *,
    user_id: str,
    k: int | None = None,
    candidates: int | None = None,
) -> RetrievalResult:
    return _get_engine().retrieve(
        query,
        user_id=user_id,
        k=settings.top_k if k is None else k,
        candidates=settings.hybrid_candidates if candidates is None else candidates,
    )


def retrieve_multi(
    query: str,
    *,
    namespaces: list[str],
    k: int | None = None,
    candidates: int | None = None,
) -> tuple[list[tuple[str, Chunk]], int]:
    """Run Hybrid Retrieval across 1..N Document Store namespaces and merge top-k by score."""
    started = time.perf_counter()
    top_k = settings.top_k if k is None else max(1, int(k))
    unique_ns = list(dict.fromkeys(ns for ns in namespaces if ns))
    if not unique_ns:
        return [], 0

    engine = _get_engine()
    cand = settings.hybrid_candidates if candidates is None else candidates

    merged: list[tuple[str, Chunk]] = []
    seen_ids: set[tuple[str, str]] = set()
    for ns in unique_ns:
        res = engine.retrieve(query, user_id=ns, k=top_k, candidates=cand)
        for chunk in res.chunks:
            key = (ns, chunk.chunk_id)
            if key in seen_ids:
                continue
            seen_ids.add(key)
            merged.append((ns, chunk))

    merged.sort(key=lambda item: item[1].score, reverse=True)
    elapsed_ms = int((time.perf_counter() - started) * 1000)
    return merged[:top_k], elapsed_ms


def invalidate_corpus_stats(user_id: str) -> None:
    """Gọi sau khi ingest/xoá tài liệu. Chưa có engine thì không có gì để xoá."""
    if _get_engine.cache_info().currsize:
        _get_engine().invalidate_corpus_stats(user_id)
