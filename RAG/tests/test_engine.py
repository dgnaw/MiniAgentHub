import pytest

import src.retrieval.engine as engine_module
from src.retrieval.engine import RetrievalEngine
from src.retrieval.types import Chunk


def make_chunk(text: str, cid: str = "c") -> Chunk:
    return Chunk(text=text, source="f.txt", chunk_id=cid, score=0.5)


class FakeEmbedder:
    def __init__(self) -> None:
        self.seen: list[str] = []

    def embed_query(self, query: str) -> list[float]:
        self.seen.append(query)
        return [0.1, 0.2]


class FakeStore:
    def __init__(self, chunks: list[Chunk]) -> None:
        self.chunks = chunks
        self.limits: list[int] = []

    def search(self, vector, *, user_id: str, limit: int) -> list[Chunk]:
        self.limits.append(limit)
        return self.chunks[:limit]


class FakeStats:
    def __init__(self, dfs: dict[str, int], n_docs: int) -> None:
        self.dfs = dfs
        self._n = n_docs

        self.invalidated: list[str] = []

    def df(self, user_id: str, token: str) -> int:
        return self.dfs.get(token, 0)

    def n_docs(self, user_id: str) -> int:
        return self._n

    def invalidate(self, user_id: str) -> None:
        self.invalidated.append(user_id)


def build(chunks, *, dfs=None, n_docs=100, hybrid=True, **kwargs) -> tuple[RetrievalEngine, FakeStore]:
    store = FakeStore(chunks)
    engine = RetrievalEngine(
        embedder=FakeEmbedder(),
        store=store,
        stats=FakeStats(dfs or {}, n_docs),
        hybrid_enabled=hybrid,
        **kwargs,
    )
    return engine, store


class TestChonSoUngVien:
    def test_hybrid_lay_candidates_chu_khong_phai_k(self):
        chunks = [make_chunk(f"chunk {i}", str(i)) for i in range(30)]
        engine, store = build(chunks, hybrid=True)

        result = engine.retrieve("hà nội", user_id="u1", k=5, candidates=20)

        assert store.limits == [20]
        assert len(result.chunks) == 5

    def test_tat_hybrid_chi_lay_k(self):
        chunks = [make_chunk(f"chunk {i}", str(i)) for i in range(30)]
        engine, store = build(chunks, hybrid=False)

        result = engine.retrieve("hà nội", user_id="u1", k=5, candidates=20)

        assert store.limits == [5]
        assert result.strategy == "dense"

    def test_candidates_nho_hon_k_thi_lay_it_nhat_k(self):
        engine, store = build([make_chunk("a")], hybrid=True)
        engine.retrieve("hà nội", user_id="u1", k=5, candidates=2)
        assert store.limits == [5]

    def test_corpus_it_hon_k_khong_loi(self):
        chunks = [make_chunk("một", "1"), make_chunk("hai", "2")]
        engine, _ = build(chunks)
        result = engine.retrieve("hà nội", user_id="u1", k=5)
        assert len(result.chunks) == 2


class TestXepHang:
    def test_gan_rank_tu_1(self):
        chunks = [make_chunk(f"chunk {i}", str(i)) for i in range(5)]
        engine, _ = build(chunks, hybrid=False)
        result = engine.retrieve("hà nội", user_id="u1", k=5)
        assert [c.rank for c in result.chunks] == [1, 2, 3, 4, 5]

    def test_token_hiem_day_chunk_len_dau(self):
        # dense xếp "hà nội" trước, nhưng query có "428" hiếm -> chunk chứa 428 lên đầu.
        chunks = [make_chunk("thủ đô hà nội", "a"), make_chunk("quyết định 428", "b")]
        engine, _ = build(chunks, dfs={"428": 1, "ha": 50, "noi": 50})

        result = engine.retrieve("428 hà nội", user_id="u1", k=5)

        assert result.chunks[0].chunk_id == "b"
        assert result.chunks[0].rank == 1

    def test_khong_co_token_hiem_thi_giu_thu_tu_dense(self):
        chunks = [make_chunk("chunk a", "a"), make_chunk("chunk b", "b")]
        engine, _ = build(chunks, dfs={"ha": 50, "noi": 50})

        result = engine.retrieve("hà nội", user_id="u1", k=5)

        assert [c.chunk_id for c in result.chunks] == ["a", "b"]

    def test_store_rong(self):
        engine, _ = build([])
        result = engine.retrieve("hà nội", user_id="u1", k=5)
        assert result.chunks == ()


class TestThongTinKetQua:
    def test_strategy_hybrid(self):
        engine, _ = build([make_chunk("a")])
        assert engine.retrieve("hà nội", user_id="u1").strategy == "dense+lexical"

    def test_co_timings(self):
        engine, _ = build([make_chunk("a")])
        timings = engine.retrieve("hà nội", user_id="u1").timings_ms
        assert {"embed", "search"} <= set(timings)

    def test_query_transformer_duoc_ap_truoc_khi_embed(self):
        embedder = FakeEmbedder()
        engine = RetrievalEngine(
            embedder=embedder,
            store=FakeStore([make_chunk("a")]),
            stats=FakeStats({}, 100),
            transformer=lambda q: f"translated {q}",
        )

        result = engine.retrieve("hà nội", user_id="u1")

        assert embedder.seen == ["translated hà nội"]
        assert result.query_used == "translated hà nội"


class FakeRunTree:
    def __init__(self) -> None:
        self.metadata: dict = {}

    def add_metadata(self, metadata: dict) -> None:
        self.metadata.update(metadata)


class TestTraceMetadata:
    def test_ghi_du_du_kien_de_doc_trace(self, monkeypatch):
        fake = FakeRunTree()
        monkeypatch.setattr(engine_module, "get_current_run_tree", lambda: fake)
        chunks = [
            make_chunk("thủ đô hà nội", "a"),
            make_chunk("quyết định 428", "b"),
        ]
        engine, _ = build(chunks, dfs={"428": 1, "ha": 50, "noi": 50})

        result = engine.retrieve("428 hà nội", user_id="u1", k=2)

        assert fake.metadata["retrieval_strategy"] == "dense+lexical"
        assert fake.metadata["candidate_count"] == 2
        assert fake.metadata["rare_tokens"] == ["428"]
        assert fake.metadata["lexical_ranked_idx"] == [1]
        assert fake.metadata["rrf_k"] == 60
        assert set(fake.metadata["timings_ms"]) == {
            "embed", "search", "stats", "rank"
        }
        moves = {m["chunk_id"]: m for m in fake.metadata["rank_moves"]}
        # "b" dense rank 2 nhưng được lexical đẩy lên final rank 1.
        assert moves["b"]["dense_rank"] == 2
        assert moves["b"]["final_rank"] == 1
        assert fake.metadata["retrieved_count"] == len(result.chunks)

    def test_tat_hybrid_metadata_rong(self, monkeypatch):
        fake = FakeRunTree()
        monkeypatch.setattr(engine_module, "get_current_run_tree", lambda: fake)
        engine, _ = build([make_chunk("a", "a")], hybrid=False)

        engine.retrieve("hà nội", user_id="u1")

        assert fake.metadata["retrieval_strategy"] == "dense"
        assert fake.metadata["rare_tokens"] == []
        assert fake.metadata["lexical_ranked_idx"] == []
        assert fake.metadata["timings_ms"]["stats"] == 0.0


class TestInvalidate:
    def test_xoa_cache_df_sau_khi_ingest(self):
        stats = FakeStats({}, 100)
        engine = RetrievalEngine(
            embedder=FakeEmbedder(), store=FakeStore([]), stats=stats
        )

        engine.invalidate_corpus_stats("u1")

        assert stats.invalidated == ["u1"]
