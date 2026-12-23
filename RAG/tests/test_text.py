import pytest

from src.retrieval.text import normalize, tokenize


class TestNormalize:
    def test_bo_dau_tieng_viet(self):
        assert normalize("Đường cao tốc Bắc–Nam") == "duong cao toc bac nam"

    def test_ha_chu_thuong_va_gop_khoang_trang(self):
        assert normalize("  Hòn   Khoai!! ") == "hon khoai"

    def test_giu_lai_chu_so(self):
        assert normalize("428/QĐ-TTg") == "428 qd ttg"

    def test_chuoi_rong(self):
        assert normalize("") == ""


class TestTokenize:
    def test_tach_ma_quyet_dinh_thanh_token(self):
        # "428/QĐ-TTg" phải tách được để "428" và "ttg" thành token hiếm riêng,
        # không dính thành một cụm không bao giờ khớp.
        assert tokenize("Nghị định 428/QĐ-TTg") == ["nghi", "dinh", "428", "qd", "ttg"]

    def test_bo_token_mot_ky_tu(self):
        # Token 1 ký tự là nhiễu: "a", "b" không mang tín hiệu từ vựng.
        assert tokenize("a b c") == []

    def test_bo_stopword_sau_khi_phu_dau(self):
        # "và" -> "va": hư từ, phải bị loại. Trước đây giữ lại nên khi corpus ít dùng
        # nó vượt ngưỡng df và thành "từ hiếm giả".
        assert tokenize("a và b") == []

    def test_chuoi_rong(self):
        assert tokenize("") == []
