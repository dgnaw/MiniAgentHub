"""Chuẩn hóa và tách token dùng chung cho query và corpus.

Query và `df` phải dùng CÙNG một hàm tokenize; nếu lệch, `df` sẽ nói dối.
"""

import re
import unicodedata

# NFD không tách được "đ" vì nó là một chữ cái riêng, không phải d + dấu.
# Postgres `unaccent` map đ→d; ở đây làm tương đương để hai bên khớp nhau.
_D_MAP = str.maketrans({"đ": "d"})

_NON_ALNUM = re.compile(r"[^a-z0-9]+")

# Danh sách các từ hiếm giả (fake rare words) trong tiếng Việt, dùng để lọc ra khỏi tokenization.
VI_UNACCENTED_STOPWORDS = {
    # Từ để hỏi & khẩu ngữ dễ biến thành "từ hiếm giả" trong văn bản Wiki
    "gi", "co", "nhi", "sao", "vay", "the", "oi", "nha", "chu", "dau",
    # Hư từ, liên từ, giới từ phổ biến
    "la", "ma", "va", "de", "cho", "cua", "voi", "khi", "thi", "den",
    "nay", "kia", "do", "day", "cac", "nhung", "mot", "nhu", "da", "se", "dang",
}
    
# Chuẩn hoá câu từ để dễ dàng so khớp dữ liệu (đặc biệt dùng cho lexical search).
# dense search với bge-m3 có khả năng tự xử lý dấu câu.
# lexical search (ách token, tính tần suất từ DF, và so khớp chính xác từ hiếm) thì không. 
# Ví dụ: "Công ty", "Công Ty", "cong ty" → "cong ty""
def normalize(text: str) -> str:
    # Đồng nhất ký tự đặc biệt và chuyển về chữ thường, casefold() > lower() vì xử được cả chữ la mã, tiếng đức,...
    text = unicodedata.normalize("NFKC", text).casefold() 
    # Mổ xẻ và loại bỏ dấu, ví dụ: "công ty" → "cong ty"
    text = unicodedata.normalize("NFD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    # Xử lý riêng case đ -> d vì đ là case đặc biệt, không phải dấu câu
    text = text.translate(_D_MAP)
    # Xoá ký tự đặc biệt và bỏ khoảng trắng thừa, ví dụ: "cong ty!" → "cong ty"
    text = _NON_ALNUM.sub(" ", text)
    return " ".join(text.split())

def is_valid_token(token: str) -> bool:
    # Ngưỡng độ dài giữ nguyên như cũ (>= 2). KHÔNG nâng lên 2-ký-tự-phải-allowlist:
    # làm vậy giết luôn "qd" trong "428/QĐ-TTg" và "ha" trong "Hà Nội" — đúng những
    # token mà lexical sinh ra để bắt. Token 2 ký tự rác đã được lọc bằng stopword.
    return len(token) >= 2 and token not in VI_UNACCENTED_STOPWORDS

def tokenize(text: str) -> list[str]:
    return [t for t in normalize(text).split() if is_valid_token(t)]