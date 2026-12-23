"""
Đây là phần "hybrid" thật sự: 

- bge-m3: dense lo ngữ nghĩa 80%
- lexical: tương đương bộ lọc 20% còn lại
    ví dụ: quyết định / số hiệu / tên riêng 
    -> những thứ dense hay bỏ sót vì chúng chiếm quá ít "ý nghĩa" trong vector.

- DF (Document Frequency) tần suất xuất hiện của token trong corpus
- IDF (Inverse Document Frequency) = 1/DF, token hiếm có IDF cao, token phổ biến có IDF thấp.
    -> DF cao thì IDF thấp (tần suất cao thì độ hiếm thấp)
"""

# Callable là kiểu dữ liệu đại diện cho một đối tượng có thể được gọi như một hàm.
# Sequence là một kiểu dữ liệu đại diện cho một chuỗi các phần tử như list hay tuple (Sequence như lớp trừu tượng). 
from typing import Callable, Sequence 

from src.retrieval.text import tokenize
from src.retrieval.types import Chunk

# Hàm lọc từ hiếm trong query dựa trên DF, token của query <= max_df_ratio * n_docs. 
# Token không có trong corpus (df = 0) cũng bị loại.
def rare_query_tokens(
    # query của người dùng, là đầu vào chính 
    query: str,
    # df là một tham số dạng hàm, nhận vào một token (chuỗi) và trả về số lượng tài liệu chứa token đó trong corpus.
    df: Callable[[str], int], 
    # Chỉ định rằng tất cả các tham số sau * phải được truyền dưới dạng từ khóa (keyword arguments) thay vì vị trí (positional arguments) -> self-documenting
    *,
    # n_docs là tổng số tài liệu trong corpus, được dùng để tính toán giá trị tối đa của df.
    n_docs: int,
    # Giá trị tối đa của df là 2% trong corpus, không được vượt quá 2% (0.02) của tổng số tài liệu.
    max_df_ratio: float = 0.02,
) -> list[str]:
    if n_docs <= 0:
        return []

    # Max_df là giá trị tối đa của df, seen là tập hợp các token đã gặp, rare là danh sách các token hiếm.
    max_df = max_df_ratio * n_docs
    seen: set[str] = set()
    rare: list[str] = []

    """
    Đưa query vào tokenize để tách thành token sau đó duyệt qua từng token.
    Nếu token đã xuất hiện thì continue, nếu chưa thì add vào seen.
    Gọi df(token) để lấy tần suất của token trong corpus.
    Nếu tần suất nằm trong khoảng dưới 2% thì add vào list rare
    """
    for token in tokenize(query):
        if token in seen:
            continue
        seen.add(token)

        count = df(token)
        if 0 < count <= max_df:
            rare.append(token)
    return rare

# Hàm gán trọng số cho token, nếu token có chứa số thì là 2.0, nếu không thì là 1.0.
def token_weight(token: str, *, digit_weight: float = 2.0) -> float:
    """Token có chữ số được nhân trọng số: mã quyết định/số hiệu là tín hiệu mạnh."""
    return digit_weight if any(ch.isdigit() for ch in token) else 1.0


def lexical_rankings(
    candidates: Sequence[Chunk],
    rare_tokens: Sequence[str],
    *,
    digit_weight: float = 2.0,
) -> list[int]:
    # Cú pháp dict comprehension tạo nhanh một dictionary mới bằng cách lặp qua các phần tử của iterable.
    weights = {t : token_weight(t, digit_weight=digit_weight) for t in rare_tokens} # "428: 2.0, quyết định: 1.0"

    """
    Duyệt qua từng candidate, tính điểm dựa trên số token hiếm khớp và trọng số.
    List điểm được lưu dưới dạng tuple (index, score) để sau này có thể sắp xếp theo score.
    """
    scored: list[tuple[int, float]] = []
    for idx, candidate in enumerate(candidates): # Dùng enumerate để tự động đánh số index cho từng candidate
        # Tách candidate.text thành các token và lưu vào present.
        present = set(tokenize(candidate.text))
        # Biểu thức tính tổng điểm cho các token hiếm trong candidate
        score = sum(w for token, w in weights.items() if token in present) # w là trọng số của token hiếm, nếu token có trong present thì cộng vào score
        if score > 0:
            scored.append((idx, score))

    """
    Hoà điểm thì giữ thứ tự dense (sort ổn định trên chỉ số gốc).
    pair[1] là score, pair[0] là index. Sắp xếp theo score giảm dần, nếu bằng nhau thì theo index tăng dần.
    Lý do -pair[1] là vì muốn sắp xếp theo score giảm dần, còn pair[0] là để giữ thứ tự dense khi hoà điểm.
    """
    scored.sort(key=lambda pair: (-pair[1], pair[0])) 
    return [idx for idx, _ in scored]


def rrf_fuse(
    dense: Sequence[int],
    lexical: Sequence[int],
    *,
    rrf_k: int = 60, # 60 là con số thường mặc định được chọn, chỉ điều chỉnh dựa trên số lượng corpus và độ dài query nếu cảm thấy kết quả rrf không tốt.  
) -> list[tuple[int, float]]:
    """
    Gộp thứ hạng Dense và Lexical thành một bảng điểm RRF chung.
    
    Chunk có mặt ở cả 2 nhánh sẽ được cộng điểm 2 lần (ưu tiên cao nhất).
    Chunk chỉ có trong Dense vẫn giữ điểm gốc (không bị xóa mất câu nào).
    """
    # Dict lưu điểm số
    scores: dict[int, float] = {}

    # Tính score theo công thức RRF: 1 / (k + rank), rank bắt đầu từ 1 (default=0).
    for rank, idx in enumerate(dense, start=1):
        scores[idx] = scores.get(idx, 0.0) + 1.0 / (rrf_k + rank)
    # Tính score cho lexical, nếu chunk đã có trong dense thì cộng thêm điểm, nếu chưa có thì tạo mới.
    for rank, idx in enumerate(lexical, start=1):
        scores[idx] = scores.get(idx, 0.0) + 1.0 / (rrf_k + rank)

    # Trả về danh sách (key,val) tương đương với (index, score) được sắp xếp theo score giảm dần.
    return sorted(scores.items(), key=lambda pair: -pair[1])
