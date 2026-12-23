"""Kiểu dữ liệu ra khỏi Retrieval Engine.

Không dùng `langchain_core.documents.Document` ở đây: LangChain là chi tiết
triển khai của adapter, không được lọt qua ranh giới.
"""

from dataclasses import dataclass, field
from typing import Sequence

# Thông tin về một chunk trong corpus, kèm điểm dense (cosine similarity) và rank lexical.
@dataclass(frozen=True) # đảm bảo các tầng sau không sửa dữ liệu
class Chunk:
    # chuỗi text gốc, đã chuẩn hoá bằng normalize(), tokenize() trong text.py
    text: str
    # file_name — dùng cho citation
    source: str    
    chunk_id: str
    # điểm cosine trả về từ vector search
    score: float     
    # gán sau khi xếp lại
    rank: int = 0        

# Dữ liệu đầu ra từ engine truy xuất
# Bao gồm các chunk, chuỗi query embed (sau transform), strategy truy xuất, và time implement từng bước.
@dataclass(frozen=True)
class RetrievalResult:
    chunks: Sequence[Chunk] 
    # lưu lại query gốc để debug -> chuỗi nào được gửi
    query_used: str      
    # "dense" | "dense+lexical" -> biết kết quả sinh ra từ strat nào
    strategy: str        
    # thời gian thực hiện, dùng field(default_factory) để tránh lỗi dùng chung dict trong memory
    timings_ms: dict[str, float] = field(default_factory=dict) 
