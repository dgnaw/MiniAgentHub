import pytest
from langchain_core.documents import Document

from src.retrieval.adapters.pgvector_store import PgVectorStore


class FakeVectorStore:
    def __init__(self, pairs):
        self.pairs = pairs
        self.calls = []

    def similarity_search_with_score_by_vector(self, vector, k, filter=None, **kwargs):
        self.calls.append({"vector": vector, "k": k, "filter": filter})
        return self.pairs[:k]


class TestPgVectorStore:
    def test_map_document_va_khoang_cach_thanh_chunk(self):
        doc = Document(page_content="Hòn Khoai", metadata={"file_name": "khoai.txt"})
        store = PgVectorStore(FakeVectorStore([(doc, 0.2)]))

        chunks = store.search([0.1], user_id="u1", limit=5)

        assert chunks[0].text == "Hòn Khoai"
        assert chunks[0].source == "khoai.txt"
        assert chunks[0].chunk_id  # không rỗng, dùng để debug/citation
        assert chunks[0].score == pytest.approx(0.8)  # 1 - cosine distance

    def test_loc_theo_user_va_truyen_limit(self):
        store = PgVectorStore(FakeVectorStore([]))

        store.search([0.1], user_id="u1", limit=20)

        call = store._vs.calls[0]
        assert call["k"] == 20
        assert call["filter"] == {"user_id": "u1"}
