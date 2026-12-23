from src.retrieval.stats import df_from_texts


class TestDfFromTexts:
    def test_dem_theo_chunk_khong_phai_theo_lan_xuat_hien(self):
        # "hà" xuất hiện 3 lần nhưng chỉ ở 1 chunk -> df = 1, không phải 3.
        stats = df_from_texts(["hà nội hà nội hà nội", "hòn khoai"])
        assert stats.df("ha") == 1

    def test_n_docs_la_so_chunk(self):
        assert df_from_texts(["a b", "c d", "e f"]).n_docs == 3

    def test_dung_chung_tokenize_voi_query(self):
        # Có dấu hay không dấu đều phải ra cùng token, nếu không df sẽ nói dối.
        stats = df_from_texts(["Đường cao tốc"])
        assert stats.df("duong") == 1

    def test_token_khong_ton_tai(self):
        assert df_from_texts(["a b"]).df("xyz") == 0

    def test_corpus_rong(self):
        stats = df_from_texts([])
        assert stats.n_docs == 0
        assert stats.df("bat_ky") == 0
