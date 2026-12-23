from src.prompt_context import format_context
from src.retrieval.types import Chunk, RetrievalResult


def result_of(*chunks: Chunk) -> RetrievalResult:
    return RetrievalResult(
        chunks=chunks, query_used="q", strategy="dense+lexical", timings_ms={}
    )


class TestFormatContext:
    def test_co_rank_va_nguon(self):
        text = format_context(
            result_of(Chunk(text="Hòn Khoai thuộc Cà Mau", source="khoai.txt", chunk_id="a", score=0.5, rank=1))
        )
        assert "khoai.txt" in text
        assert "[1]" in text
        assert "Hòn Khoai thuộc Cà Mau" in text

    def test_khong_lo_user_id_hay_metadata_tho(self):
        # Bug cũ: prompt nhận str(list[Document]) nên lộ cả metadata user_id.
        text = format_context(
            result_of(Chunk(text="nội dung", source="a.txt", chunk_id="a", score=0.5, rank=1))
        )
        assert "user_id" not in text
        assert "{" not in text

    def test_ket_qua_rong_co_cau_ro_rang(self):
        assert "Không tìm thấy" in format_context(result_of())
