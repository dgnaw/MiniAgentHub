# Ranh giới của Retrieval Engine

> Spec mỏ neo cho Bước 1 (lexical boost) và Bước 2 (cross-lingual).
>
> Mục đích không phải làm kiến trúc đẹp, mà để hai bước sắp tới có **một cửa vào
> duy nhất** phải sửa — và để sau này bê được module sang Mini Agent Hub.

## Port & Adapter Architecture --> Tách Ingestion/Retrieval pipeline

- Chỉ **`src/retrieval/`** được đóng thành package có ranh giới cứng. Phần còn lại của `src/` vẫn phẳng.
- Cửa vào duy nhất: `retrieve(query, *, user_id, k, candidates) -> RetrievalResult`.
- Trả **chunk có cấu trúc**, không trả string đã format sẵn, không trả `langchain.Document`.
- Bốn cổng nội bộ: `QueryTransformer`, `Embedder`, `ChunkStore`, `CorpusStats`. Không plugin registry, không DI container.
- Luật cứng: `src/retrieval/` không import `src/api/*`, `src/auth.py`, `src/storage.py`, `src/history.py`; không đọc `Settings` trực tiếp.
- Engine là **sync**. Async wrapper nằm ở tầng API.

## 1. Vì sao cần ranh giới này (và vì sao chỉ ở đây)

Bước 1 và Bước 2 đều là thay đổi **bên trong** đường `query → search → context`:

| Bước | Thay đổi | Chạm vào |
|---|---|---|
| Bước 1 — lexical boost | lấy dư 20 ứng viên, xếp lại theo token hiếm + RRF | cách search + một nguồn `df()` |
| Bước 2 — cross-lingual | dịch/normalize query, có thể đổi embedding | bước trước khi embed + model |

Cả hai đều không cần biết gì về auth, storage, HTTP, LLM. Nếu chúng nằm rải trong
`retriever.py` + `pipeline.py` + `chat.py` thì mỗi lần đổi là mỗi lần sờ 3 file.
Gom lại một package thì đổi ở một chỗ, và `eval` đo đúng đường production chạy.

Ngược lại, **không** có lý do đóng gói `src/api/`, `src/ingestion.py`, `src/history.py`
lúc này — chúng không bị Bước 1/2 chạm tới, và đóng gói suông là chi phí thuần.

**Không phải mục tiêu:** microservice, layer hóa toàn backend, message queue, DI framework.

## 2. Trong ranh giới và ngoài ranh giới

| Trong `src/retrieval/` | Ngoài |
|---|---|
| transform query | verify token / auth |
| embed query | upload file, storage |
| similarity search + lọc `user_id` | chat history |
| lexical boost / RRF (Bước 1) | prompt template, gọi LLM |
| tính `df` từ corpus | HTTP route, LangSmith trace |
| trả `RetrievalResult` | format string cho prompt |

`context` trong prompt là **do caller dựng** từ `RetrievalResult`, không do engine trả.
Đây là điều kiện để Hub lấy được chunk thô mà tự quyết định cách trình bày.

## 3. Interface

```python
from dataclasses import dataclass
from typing import Protocol, Sequence

@dataclass(frozen=True)
class Chunk:
    text: str
    source: str          # file_name — dùng cho citation
    chunk_id: str
    score: float
    rank: int            # gán sau khi xếp lại

@dataclass(frozen=True)
class RetrievalResult:
    chunks: Sequence[Chunk]
    query_used: str              # chuỗi thực sự đem đi embed (sau transform)
    strategy: str                # "dense" | "dense+lexical"
    timings_ms: dict[str, float]

def retrieve(
    query: str,
    *,
    user_id: str,
    k: int = 5,
    candidates: int = 20,        # Bước 1: lấy dư rồi xếp lại; `candidates >= k`
) -> RetrievalResult: ...
```

## 4. Các cổng nội bộ

Mỗi cổng là một `Protocol` — đủ để mock trong test và để thay implementation,
không cần cơ chế đăng ký.

```python
class QueryTransformer(Protocol):
    def __call__(self, query: str) -> str: ...

class Embedder(Protocol):
    def embed_query(self, query: str) -> list[float]: ...

class ChunkStore(Protocol):
    def search(self, vector: list[float], *, user_id: str, limit: int) -> list[Chunk]: ...

class CorpusStats(Protocol):
    def df(self, token: str) -> int: ...
```

| Cổng | Bước nào cần | Thay bằng gì về sau |
|---|---|---|
| `QueryTransformer` | Bước 2 | dịch query, normalize dấu |
| `Embedder` | Bước 2 | bge-m3 ↔ model đa ngữ khác |
| `ChunkStore` | Bước 1 | Postgres ↔ backend khác của Hub |
| `CorpusStats` | Bước 1 | `ts_stat` ↔ cache theo user |

`CorpusStats` phải phản ánh **df toàn corpus**, không phải df trong 20 ứng viên —
tính IDF trong ứng viên chỉ cho 0.731, không cải thiện gì (`docs/why-not-hybrid.md` §4).

## 5. Luật phụ thuộc

1. `src/retrieval/` **không** import `src/api/*`, `src/auth.py`, `src/storage.py`, `src/history.py`.
2. `src/retrieval/` **không** đọc `src.config.settings`. Mọi tham số vào qua hàm.
   Người đọc `Settings` là tầng API/adapter, không phải engine.
3. `langchain` `Document` chỉ tồn tại trong adapter (`ChunkStore` implementation).
   Ra khỏi engine là `Chunk` của mình.
4. Engine sync, không `async def`, không tự mở connection toàn cục.
5. Không có biến global mutable trong package.

Vi phạm luật 1–2 là mất khả năng bê sang Hub. Vi phạm luật 3 là kéo LangChain
theo vào mọi nơi dùng lại.

## 6. Hiện trạng → sau refactor

| Hiện tại | Sau |
|---|---|
| `src/retriever.py` đọc `settings` ở module level, trả `BaseRetriever` | `src/retrieval/engine.py` trả `RetrievalResult` |
| `src/pipeline.py` bind `{context: retriever}` → prompt nhận `str(list[Document])` | pipeline dựng context từ `RetrievalResult` |
| `eval/run_eval.py:174` gọi `get_retriever(...)` | `eval/run_eval.py` gọi `retrieve(...)` — cùng đường với production |
| `src/config.py` giữ `top_k`, `score_threshold` | `top_k`/`hybrid_*` truyền vào engine; `score_threshold` giữ lại nhưng **no-op** (xem §9) |

Việc chuyển `{context: retriever}` sang dựng context tường minh **sửa luôn** lỗi
đang có: prompt hiện nhận `str(list[Document])` và lộ `user_id` trong context.

**Trạng thái 03/11/2026 — Bước 1 đã xong.** Hàm `retrieve()` nằm ở
`src/retrieval_factory.py` (tầng lắp ráp, nơi duy nhất đọc `Settings`); package
`src/retrieval/` chỉ nhận dependency qua constructor. `src/retriever.py` đã xoá.
`tests/test_boundary.py` chặn import ngược từ nay.

## 7. Lộ trình bám theo seam

**Bước 1 — lexical boost** (commit riêng, sau khi `08e0e7c` được push):

- `ChunkStore.search(..., limit=candidates)` thay cho `k`.
- Thêm `CorpusStats.df()`; nguồn `ts_stat` hoặc cache refresh lúc ingest.
- Thêm bước xếp lại + RRF trong engine; `strategy = "dense+lexical"`.
- Chuẩn hóa token (NFKC, `unaccent`, lowercase) **nằm trong bước này**, không phải phase riêng.
- Cờ bật/tắt. Nếu `recall@5` < 0.731 thì tắt cờ và ghi lại kết quả.
- **Kết quả 03/11/2026:** recall@5 **0.808** · MRR@5 0.679 · top1 0.577 (26 câu).
  Cứu `#20` (MISS → 1) và `#22` (MISS → 2), không mất câu nào; `#15`/`#16` tụt
  1 → 2 nhưng vẫn trong top-5. Giữ cờ bật.

**Bước 2 — cross-lingual** (commit riêng):

- Thêm `QueryTransformer` (dịch hoặc normalize) trước `Embedder`.
- Có thể thay `Embedder`; `query_used` trong kết quả để debug khi transform sai.
- Chỉ refactor đúng các seam xuất hiện ở đây — không mở rộng phạm vi.

## 8. Deploy riêng về sau

Chỉ `src/retrieval/` được đóng, phần còn lại vẫn phẳng — và thế là đủ.

- **Bê sang Hub:** copy `src/retrieval/` + khai báo dependency của nó. Không cần `api/`, `auth.py`, `history.py`.
- **Hoặc mở endpoint:** `api/` gọi `retrieve()`, giữ nguyên app này.
- **Điều kiện để bê được** chính là §5, không phải cấu trúc thư mục. Một cây thư mục sâu mà import ngược thì vẫn dính; một package phẳng mà chiều phụ thuộc sạch thì vẫn bê được.
- **Khi nào tách repo:** khi Hub thực sự được làm, không sớm hơn. Tách sớm chỉ tạo hai chỗ phải sync.

## 9. Đã chốt

- `user_id` giữ nguyên trong signature, chưa generic hóa thành `scope`/`filters`. Hub chưa tồn tại nên generic hóa bây giờ là đoán mò; đổi tên sau rất rẻ.
- Engine **sync**; async wrapper ở tầng API (hiện `/chat` còn blocking — xử lý riêng).
- Chỉ `src/retrieval/` được đóng gói.
- `score_threshold` **không** đưa vào `retrieve()`, giữ lại như một núm đã tắt. Ngưỡng
  tuyệt đối trên cosine đã đo là phản tác dụng: chunk chứa đáp án đúng nằm **0.48–0.50**,
  nên `0.55` chặn nhầm đáp án còn `0.3` thì không lọc được gì. Sau RRF thang điểm là
  `1/(rrf_k + rank)` ≈ 0.016 nên cũng không so được với cosine nữa — threshold mất chỗ đứng
  ở cả hai phía: sau fuse thì vô nghĩa, trước fuse thì đã đo là hại.

## 10. Để ngỏ

- Nếu sau này thật sự cần lọc rác (corpus lớn hơn hẳn, hoặc đổi embedder làm đổi phân bố
  điểm), dùng ngưỡng **tương đối** trên ứng viên dense: `score >= alpha * top1_score`
  với `alpha ≈ 0.85`, không dùng hằng số tuyệt đối. Chưa làm vì chưa có bằng chứng nào cần.

## 11. Điều kiện xem lại

- Nếu Bước 1 không vượt 0.731 → tắt cờ, giữ interface (interface vẫn đúng dù tính năng bị bỏ).
- Nếu Bước 2 chọn hướng "đổi embedding" mà không cần transform → `QueryTransformer` thành no-op, vẫn giữ cổng.
- Nếu Hub bị hoãn vô thời hạn → vẫn giữ §5, vì nó rẻ và làm eval/production khớp đường.
