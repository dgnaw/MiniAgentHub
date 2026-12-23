"""Adapter CorpusStats: đọc text các chunk của user, tính df, cache có TTL."""

import time
from typing import Callable

from sqlalchemy import text

from src.retrieval.stats import DocumentFrequency, df_from_texts

_LOAD_USER_TEXTS = text(
    "SELECT document FROM langchain_pg_embedding "
    "WHERE cmetadata->>'user_id' = :uid"
)


class PostgresCorpusStats:
    """df toàn corpus của một user.

    Cache là bắt buộc chứ không phải tối ưu: mỗi query cần df của vài token,
    không được quét lại toàn bộ text mỗi lần. TTL là lưới an toàn; đường đúng
    là gọi `invalidate(user_id)` ngay sau khi ingest/xoá tài liệu.
    """

    def __init__(
        self,
        loader: Callable[[str], DocumentFrequency],
        *,
        ttl_seconds: float = 300.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._loader = loader
        self._ttl = ttl_seconds
        self._clock = clock
        self._cache: dict[str, tuple[float, DocumentFrequency]] = {}

    @classmethod
    def from_engine(cls, engine, **kwargs) -> "PostgresCorpusStats":
        def loader(user_id: str) -> DocumentFrequency:
            with engine.connect() as conn:
                texts = (
                    conn.execute(_LOAD_USER_TEXTS, {"uid": user_id}).scalars().all()
                )
            return df_from_texts(texts)

        return cls(loader, **kwargs)

    def _stats(self, user_id: str) -> DocumentFrequency:
        entry = self._cache.get(user_id)
        now = self._clock()

        if entry is not None and now - entry[0] < self._ttl:
            return entry[1]

        stats = self._loader(user_id)
        self._cache[user_id] = (now, stats)
        return stats

    def df(self, user_id: str, token: str) -> int:
        return self._stats(user_id).df(token)

    def n_docs(self, user_id: str) -> int:
        return self._stats(user_id).n_docs

    def invalidate(self, user_id: str) -> None:
        self._cache.pop(user_id, None)
