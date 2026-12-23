import pytest

from src.retrieval.lexical import (
    lexical_rankings,
    rare_query_tokens,
    rrf_fuse,
    token_weight,
)
from src.retrieval.types import Chunk


def chunk(text: str, cid: str = "c") -> Chunk:
    return Chunk(text=text, source="f.txt", chunk_id=cid, score=0.5)


class TestRareQueryTokens:
    def test_chi_giu_token_hiem(self):
        # df phải trả int theo hợp đồng CorpusStats: token lạ -> 0, không phải None.
        df = lambda t: {"pgvector": 2, "nam": 50}.get(t, 0)
        assert rare_query_tokens("pgvector và nam", df, n_docs=100) == ["pgvector"]

    def test_bien_dung_bang_nguong_van_duoc_giu(self):
        # 2/100 == 0.02 -> đúng ngưỡng, phải giữ (dùng <=, không phải <).
        assert rare_query_tokens("khoai", {"khoai": 2}.get, n_docs=100) == ["khoai"]

    def test_khu_trung_lap_giu_thu_tu(self):
        df = {"hon": 1, "khoai": 1}.get
        assert rare_query_tokens("hon khoai hon", df, n_docs=100) == ["hon", "khoai"]

    def test_token_khong_co_trong_corpus_bi_loai(self):
        # df = 0: không thể khớp chunk nào, giữ lại chỉ tốn công.
        assert rare_query_tokens("xyz abc", lambda t: 0, n_docs=100) == []

    def test_query_rong(self):
        assert rare_query_tokens("", lambda t: 1, n_docs=100) == []

    def test_hu_tu_phu_dau_khong_thanh_tu_hiem_gia(self):
        # Ca thật quan sát qua LangSmith: "tháng 12/2003 làm gì cơ ?" từng cho
        # rare_tokens = ["2003", "gi"], kéo chunk Hà Nội / đường sắt lên trên chunk
        # biến đổi khí hậu. "gi" và "co" là hư từ sau khi phủ dấu -> phải bị loại
        # ngay ở tokenize, không phụ thuộc df.
        df = lambda t: {"2003": 1, "gi": 1, "co": 1}.get(t, 0)
        assert rare_query_tokens("tháng 12/2003 làm gì cơ ?", df, n_docs=100) == ["2003"]


class TestTokenWeight:
    def test_token_co_chu_so_nang_hon(self):
        assert token_weight("428") == 2.0

    def test_token_thuong(self):
        assert token_weight("pgvector") == 1.0

    def test_token_co_dau_gach_cheo_da_bi_tach(self):
        # "428/QĐ-TTg" được tokenize thành "428", "qd", "ttg" nên "428" vẫn nặng.
        assert token_weight("428") > token_weight("ttg")


class TestLexicalRankings:
    def test_token_co_so_thang_token_thuong(self):
        # cùng khớp 1 token hiếm, nhưng "428" nặng gấp đôi "nghi".
        candidates = [chunk("nghị định về đất đai", "a"), chunk("quyết định 428 về đất", "b")]
        assert lexical_rankings(candidates, ["nghi", "428"]) == [1, 0]

    def test_chunk_khong_khop_bi_loai(self):
        candidates = [chunk("hà nội", "a"), chunk("hòn khoai", "b")]
        assert lexical_rankings(candidates, ["khoai"]) == [1]

    def test_khong_token_nao_khop(self):
        assert lexical_rankings([chunk("hà nội")], ["khoai"]) == []


class TestRrfFuse:
    def test_chi_co_dense_thi_giu_nguyen_thu_tu(self):
        fused = rrf_fuse([3, 1, 2], [])
        assert [idx for idx, _ in fused] == [3, 1, 2]

    def test_chunk_duoc_ca_hai_dong_y_len_dau(self):
        # idx 1: dense rank 2 + lexical rank 1 -> vượt idx 0 chỉ có dense rank 1.
        fused = rrf_fuse([0, 1, 2], [1])
        assert [idx for idx, _ in fused][0] == 1

    def test_diem_dung_cong_thuc(self):
        fused = dict(rrf_fuse([0], [0], rrf_k=60))
        assert fused[0] == pytest.approx(1 / 61 + 1 / 61)

    def test_khong_mat_chunk_chi_co_trong_dense(self):
        fused = rrf_fuse([0, 1], [1])
        assert sorted(idx for idx, _ in fused) == [0, 1]
