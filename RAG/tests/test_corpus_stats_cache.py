import pytest

from src.retrieval.adapters.pg_corpus_stats import PostgresCorpusStats
from src.retrieval.stats import DocumentFrequency


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


def make_loader(mapping: dict[str, DocumentFrequency]):
    calls: list[str] = []

    def loader(user_id: str) -> DocumentFrequency:
        calls.append(user_id)
        return mapping[user_id]

    loader.calls = calls  # type: ignore[attr-defined]
    return loader


def stats_of(n_docs: int, **counts: int) -> DocumentFrequency:
    return DocumentFrequency(counts=counts, n_docs=n_docs)


class TestPostgresCorpusStats:
    def test_doc_df_tu_loader(self):
        loader = make_loader({"u1": stats_of(10, khoai=1)})
        stats = PostgresCorpusStats(loader, clock=FakeClock())

        assert stats.df("u1", "khoai") == 1
        assert stats.n_docs("u1") == 10
        assert stats.df("u1", "xyz") == 0

    def test_trong_ttl_thi_khong_load_lai(self):
        loader = make_loader({"u1": stats_of(10)})
        clock = FakeClock()
        stats = PostgresCorpusStats(loader, ttl_seconds=300, clock=clock)

        stats.n_docs("u1")
        clock.now = 100
        stats.n_docs("u1")

        assert loader.calls == ["u1"]  # type: ignore[attr-defined]

    def test_het_ttl_thi_load_lai(self):
        loader = make_loader({"u1": stats_of(10)})
        clock = FakeClock()
        stats = PostgresCorpusStats(loader, ttl_seconds=300, clock=clock)

        stats.n_docs("u1")
        clock.now = 301
        stats.n_docs("u1")

        assert loader.calls == ["u1", "u1"]  # type: ignore[attr-defined]

    def test_invalidate_sau_khi_ingest(self):
        loader = make_loader({"u1": stats_of(10)})
        stats = PostgresCorpusStats(loader, clock=FakeClock())

        stats.n_docs("u1")
        stats.invalidate("u1")
        stats.n_docs("u1")

        assert loader.calls == ["u1", "u1"]  # type: ignore[attr-defined]

    def test_moi_user_cache_rieng(self):
        loader = make_loader({"u1": stats_of(10), "u2": stats_of(20)})
        stats = PostgresCorpusStats(loader, clock=FakeClock())

        assert stats.n_docs("u1") == 10
        assert stats.n_docs("u2") == 20
