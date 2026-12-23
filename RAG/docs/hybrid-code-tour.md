# Đọc hiểu hybrid search trong project này

> Tài liệu học code, không phải spec. Mọi con số dưới đây đo trên corpus thật:
> 370 chunk / 12 file, user `9e4f550f-7163-405d-9af0-0a7b441e6315`.

## 1. Bức tranh tổng thể

```
 NGƯỜI DÙNG
    │  "Quyết định 428/QĐ-TTg phê duyệt quy hoạch nào?"
    ▼
┌──────────────────────────────────────────────────────────────────────┐
│ src/pipeline.py · get_or_create_rag_chain(user_id)                   │
│   retrieve_context(question) ─────────────────────────────┐          │
└───────────────────────────────────────────────────────────┼──────────┘
                                                            ▼
┌──────────────────────────────────────────────────────────────────────┐
│ src/retrieval/engine.py · RetrievalEngine.retrieve()                 │
│                                                                      │
│  1. transformer(query)        ← hiện là identity (Bước 2 cắm vào đây)│
│  2. embed_query(query_used)   ← bge-m3, GỌI ĐÚNG 1 LẦN               │
│  3. store.search(vector, user_id, limit=20)                          │
│         └─ PgVectorStore → pgvector: cosine, WHERE user_id           │
│            trả 20 chunk, mỗi chunk có score = 1 - distance           │
│                                                                      │
│  4. NHÁNH LEXICAL (chỉ chạy khi hybrid_enabled)                      │
│     a. rare_query_tokens(query)                                      │
│          tokenize → với mỗi token hỏi df → giữ token có              │
│          0 < df <= 2% × N            (N = 370 → ngưỡng 7.4)         │
│     b. lexical_rankings(20 chunk, rare)                              │
│          chấm điểm = Σ weight(token khớp); token có chữ số weight 2  │
│          chunk 0 điểm bị loại → danh sách ngắn (thường 0–5 phần tử)  │
│                                                                      │
│  5. rrf_fuse(dense_order, lexical_order, k=60)                       │
│          score = 1/(60+rank_dense) + 1/(60+rank_lexical)             │
│          chunk chỉ có trong dense vẫn được giữ (không mất câu)        │
│  6. cắt còn k=5, gán rank 1..5                                        │
└──────────────────────────────────────────────────────────────────────┘
                            │  RetrievalResult(chunks, query_used,
                            │                  strategy, timings_ms)
                            ▼
┌──────────────────────────────────────────────────────────────────────┐
│ src/prompt_context.py · format_context()                             │
│   "[1] wiki_giao_thong_viet_nam.txt\n<nội dung>\n\n[2] ..."          │
└──────────────────────────────────────────────────────────────────────┘
                            ▼
                  prompt + câu hỏi → LLM (Groq) → câu trả lời
```

Hai điều cần khắc vào đầu:

- **Lexical không tìm kiếm độc lập.** Nó chỉ xếp lại 20 chunk dense đã lấy về.
  Vì vậy nó không thể cứu thứ nằm ngoài top-20 (ví dụ #6 ở rank 35).
- **Dense giữ quyền phủ quyết.** Chunk không có tín hiệu lexical vẫn được giữ
  nguyên trong RRF, chỉ bị tụt hạng. Đó là lý do "hybrid không làm mất câu nào".

## 2. Bản đồ file

| Ưu tiên | File | Làm gì | Nhận → Trả |
|---|---|---|---|
| **[CỐT LÕI]** | `src/retrieval/lexical.py` | Toàn bộ "hybrid" thật: tìm token hiếm, chấm điểm, RRF. Pure, không DB. | query + hàm `df` → danh sách token hiếm; chunk + token → index đã xếp; 2 danh sách → điểm RRF |
| **[CỐT LÕI]** | `src/retrieval/engine.py` | Điều phối 6 bước ở §1. Nơi duy nhất biết thứ tự các bước. | query, user_id, k, candidates → `RetrievalResult` |
| **[CỐT LÕI]** | `src/retrieval/text.py` | Chuẩn hoá + tách token. Query và corpus **phải** dùng chung hàm này. | str → str đã chuẩn hoá; str → `list[str]` |
| **[CỐT LÕI]** | `src/retrieval/types.py` | `Chunk` và `RetrievalResult` (frozen dataclass). Hợp đồng dữ liệu giữa các tầng. | — |
| [HỖ TRỢ] | `src/retrieval/stats.py` | Đếm `df` từ danh sách text. Biết "1 chunk chứa 50 lần vẫn là df=1". | `Sequence[str]` → `DocumentFrequency` |
| [HỖ TRỢ] | `src/retrieval/adapters/pg_corpus_stats.py` | Lấy text của user từ Postgres, tính `df`, cache TTL 300s, `invalidate()`. | user_id → `DocumentFrequency` (có cache) |
| [HỖ TRỢ] | `src/retrieval/adapters/pgvector_store.py` | Gọi `similarity_search_with_score_by_vector`, lọc `user_id`, đổi distance → score. | vector, user_id, limit → `list[Chunk]` |
| [HỖ TRỢ] | `src/retrieval_factory.py` | Nơi **duy nhất** đọc `Settings` và dựng engine; `retrieve()` cho app và eval. | query, user_id → `RetrievalResult` |
| [HỖ TRỢ] | `src/prompt_context.py` | Biến `RetrievalResult` thành chuỗi cho prompt. | `RetrievalResult` → str |
| [HỖ TRỢ] | `src/pipeline.py` | Ghép retrieve → format → prompt → LLM. | câu hỏi → câu trả lời |
| [CÓ THỂ BỎ QUA LÚC ĐẦU] | `src/retrieval/ports.py` | 4 `Protocol` mô tả cổng. Không có logic. | — |
| [CÓ THỂ BỎ QUA LÚC ĐẦU] | `src/retrieval/adapters/hf_embedder.py` | Bọc lại embeddings PGVector đang giữ, tránh load bge-m3 lần hai. | query → vector |
| [CÓ THỂ BỎ QUA LÚC ĐẦU] | `src/retrieval/__init__.py`, `adapters/__init__.py` | Docstring nêu luật ranh giới. | — |
| [CÓ THỂ BỎ QUA LÚC ĐẦU] | `src/config.py` | 5 biến `hybrid_*` + `top_k`. | env → `Settings` |
| [CÓ THỂ BỎ QUA LÚC ĐẦU] | `src/ingestion.py` | Chỉ 3 dòng liên quan: gắn `user_id` vào metadata, gọi `_invalidate_corpus_stats` sau ingest/xoá. | file → chunk + vector |
| [CÓ THỂ BỎ QUA LÚC ĐẦU] | `eval/run_eval.py` | Gọi đúng `retrieve()` của production, tính recall/MRR, ghi log. | eval_set → bảng số |
| [CÓ THỂ BỎ QUA LÚC ĐẦU] | `tests/*.py` | 50 test. Đọc khi muốn biết một hàm **phải** hành xử thế nào. | — |

## 3. Thứ tự đọc đề xuất

Mỗi bước 15–20 phút. Đọc xong tự trả lời câu hỏi kiểm tra rồi mới sang bước sau.

1. **`types.py` + `text.py`.** Nhỏ nhất, không phụ thuộc gì.
   *Kiểm tra:* vì sao `df` bắt buộc phải dùng đúng `tokenize()` của query? Nếu corpus
   dùng cách tách khác thì chuyện gì xảy ra?
2. **`lexical.py`** — đọc từ trên xuống, đúng thứ tự hàm.
   *Kiểm tra:* với query "Quyết định 428/QĐ-TTg phê duyệt quy hoạch nào?", token nào
   được coi là hiếm và vì sao chỉ có một?
3. **`stats.py` + `adapters/pg_corpus_stats.py`.**
   *Kiểm tra:* `df` đếm số chunk hay số lần xuất hiện? Cache sống bao lâu và ai xoá nó?
4. **`engine.py`** — đọc `retrieve()` 2 lần: một lần coi `hybrid_enabled=True`, một
   lần `False`.
   *Kiểm tra:* nếu tắt hybrid, dòng nào đổi hành vi, và `limit` khác nhau thế nào?
5. **`adapters/pgvector_store.py` + `retrieval_factory.py`.**
   *Kiểm tra:* `user_id` được lọc ở đâu, và nếu bỏ tham số đó thì chuyện gì xảy ra?
6. **`prompt_context.py` + `pipeline.py`.**
   *Kiểm tra:* trước refactor prompt nhận `str(list[Document])`; chuỗi đó chứa thêm
   gì mà bây giờ không còn?
7. **`tests/test_lexical.py` + `tests/test_engine.py`.**
   *Kiểm tra:* test nào sẽ đỏ nếu ai đó bỏ `filter={"user_id": ...}`?

## 4. Thuật toán trong code, chạy tay được

### 4.1 Chuẩn hoá + tách token (`text.py`)

`normalize` làm 5 việc theo thứ tự: NFKC → casefold → NFD bỏ dấu → `đ→d` → thay
mọi ký tự không phải `a-z0-9` bằng space. `tokenize` bỏ token dài 1 ký tự.

| Input | Sau `tokenize` |
|---|---|
| `Đường cao tốc Bắc–Nam` | `duong`, `cao`, `toc`, `bac`, `nam` |
| `428/QĐ-TTg` | `428`, `qd`, `ttg` |
| `gì?` | `gi` |

Lưu ý: đây là tách theo **âm tiết**, không phải tách từ tiếng Việt. "cao tốc" thành
hai token rời, nên không còn là một khái niệm. Xem §6.3.

### 4.2 Token hiếm = IDF làm bằng tay (`rare_query_tokens`)

```
max_df = max_df_ratio × N = 0.02 × 370 = 7.4
giữ token nếu 0 < df(token) <= 7.4   (tức df <= 7)
```

Đo thật với query #20:

| token | df | hiếm? |
|---|---|---|
| `quyet` | 55 | không |
| `dinh` | 158 | không |
| `428` | **2** | **có** |
| `qd` | 13 | không |
| `ttg` | 11 | không |
| `quy` | 99 | không |

→ danh sách lexical chỉ có `428`, và đúng 2 chunk trong corpus chứa nó. Đó là toàn
bộ lý do #20 từ MISS lên rank 1. Với `pgvector` thì `df = 0` nên bị loại (không có
trong corpus thì không thể khớp).

### 4.3 Chấm điểm lexical (`lexical_rankings`, `token_weight`)

```
score(chunk) = Σ weight(token) với token hiếm có mặt trong chunk
weight = 2.0 nếu token chứa chữ số, ngược lại 1.0
chunk score = 0 bị loại khỏi danh sách
```

Ví dụ với query #22 (`cầu vượt biển Hòn Khoai nối với đường nào`): `hon` có df 96
(không hiếm), `khoai` df 3 (hiếm) → chỉ `khoai` được chấm. Ba chunk chứa `khoai`
được xếp lên, phần còn lại của top-20 không có điểm lexical.

Lưu ý: `weight` chỉ nhân đôi khi token **có chữ số**. `qd` (từ `QĐ`) và `ttg` không
có chữ số nên vẫn 1.0 — hơi lệch với câu "ưu tiên token có số/`/`" trong
`docs/why-not-hybrid.md`, vì `normalize` đã xoá dấu `/`.

### 4.4 RRF (`rrf_fuse`)

`score = 1/(k + rank)`, `k = 60`, rank bắt đầu từ 1. Dùng hạng chứ không dùng điểm
thô vì cosine (~0.5) và điểm lexical (1, 2, 3) khác thang đo.

Ví dụ tay: dense xếp `[A, B, C]`, lexical xếp `[C, B]`.

| chunk | hạng dense | hạng lexical | điểm | hạng sau RRF |
|---|---|---|---|---|
| A | 1 | – | 1/61 = 0.016393 | **3** |
| B | 2 | 2 | 1/62 + 1/62 = 0.032258 | **2** |
| C | 3 | 1 | 1/63 + 1/61 = 0.032266 | **1** |

Đọc bảng này sẽ thấy hai điều:

- Chunk dense #1 mà **không** có tín hiệu lexical bị đẩy xuống cuối. Đây chính là
  chuyện xảy ra với #15 và #16 (top1 1 → 2) khi bật hybrid.
- B và C chỉ lệch nhau 0.0000084. RRF rất nhạy với một hạng lexical; đừng kỳ vọng
  nó "ổn định" — nó chỉ nhất quán.

### 4.5 BM25 có trong code không?

**Không.** Code không có BM25: không `tf`, không bão hoà `k1`, không chuẩn hoá độ
dài, không IDF dạng log. Nó chỉ có:

| BM25 | Code này |
|---|---|
| IDF `log((N-df+0.5)/(df+0.5))` | ngưỡng nhị phân `df <= 2%N` |
| tf bão hoà theo `k1`, `b` | có/không, không quan tâm xuất hiện bao nhiêu lần |
| chuẩn hoá theo độ dài chunk | không |
| xếp hạng toàn corpus | chỉ xếp lại 20 ứng viên dense |

Đây là lựa chọn có chủ đích, không phải làm dở: Postgres/Supabase không cài BM25
(`ts_rank` không có IDF, không có `pg_search`/ParadeDB), còn tự viết BM25 đúng
nghĩa đòi bảng `term_df` + cập nhật mọi đường ghi. Xem `docs/why-not-hybrid.md`.

## 5. Chỗ mình thấy over-engineering (chỉ đề xuất, không sửa)

1. **`ports.py` — 4 Protocol, mỗi cái đúng 1 implementation.** Python không cần
   Protocol để test được: test đã dùng object giả bằng duck typing. Nếu chưa thật
   sự có ý định thay `Embedder`/`ChunkStore` trong 1–2 tháng tới, 39 dòng này chỉ
   là tài liệu dạng code. *Phương án đơn giản hơn:* xoá `ports.py`, để `engine.py`
   nhận thẳng 3 object; giữ tên cổng trong docstring.
2. **`adapters/` là package 3 file, tổng ~108 dòng.** *Đơn giản hơn:* gộp thành
   `src/retrieval/adapters.py`. Ít file hơn, vẫn test được y hệt, chỉ mất chút
   "phân tầng" mang tính thẩm mỹ.
3. **`timings_ms`, `strategy`, `chunk_id`** — `timings_ms` chưa nơi nào đọc (eval
   chỉ in `strategy`), `chunk_id` là sha1 tính lại mỗi lần retrieve và không được
   dùng ngoài test. Hữu ích khi debug, nhưng có thể bỏ nếu muốn gọn.
4. **`invalidate()` nằm trong cổng `CorpusStats`** — engine phải biết "corpus có thể
   thay đổi", trong khi engine không hề ghi corpus. *Đơn giản hơn:* để
   `retrieval_factory` giữ hàm xoá cache, engine không cần biết.
5. **`lru_cache(maxsize=1)` cho engine** — đúng và rẻ, nhưng khiến `Settings` chỉ
   được đọc một lần; đổi env lúc chạy sẽ không có tác dụng cho tới khi restart.
   Không sai, chỉ cần biết.

Ước lượng: nếu gộp hết, cùng hành vi, ~200 dòng trong 2 file thay vì 10 file.
Cái mất là khả năng "bê `src/retrieval/` sang Hub" — đó là mục tiêu bạn đã chốt,
nên **giữ nguyên là hợp lý**. Ghi ra đây để bạn biết mình đang trả giá cho cái gì.

## 6. Ba điểm kiểm tra

### 6.1 Nhánh lexical có lọc theo `user_id` không?

**Có, ở cả hai đường — nhưng bằng code, không bằng DB.**

- Dense: `PgVectorStore.search()` truyền `filter={"user_id": user_id}` xuống
  `similarity_search_with_score_by_vector`.
- Lexical: `rare_query_tokens` gọi `self._stats.df(user_id, token)`, và
  `PostgresCorpusStats` chạy `WHERE cmetadata->>'user_id' = :uid`. Vì `df` lấy theo
  user, token hiếm của user A không bị ảnh hưởng bởi corpus của user B.
- `user_id` lấy từ `current_user.id` ở `src/api/routes/chat.py:51`, tức từ auth,
  không phải client tự gửi.

Điểm cần biết: app kết nối bằng role `postgres` nên **RLS bị bỏ qua**; toàn bộ cách
ly nằm ở chỗ code có truyền filter hay không. Unit test hiện dùng store giả, nên
không có test end-to-end nào chứng minh hai user không thấy dữ liệu của nhau.

### 6.2 Index lexical lưu ở đâu, có phá stateless không?

Không có index. Không có bảng, không có cột `tsv`, không ghi DB.

`PostgresCorpusStats._cache` là `dict[user_id → (timestamp, DocumentFrequency)]`
trong RAM của **từng process**. Hệ quả:

- **Không phá stateless ở nghĩa "không có trạng thái bền"**: restart là mất, không
  có migration, không có dữ liệu phái sinh phải đồng bộ.
- **Nhưng có trạng thái tạm (per-process)**: chạy nhiều worker thì mỗi worker một
  bản cache; `invalidate()` chỉ xoá được cache của worker vừa xử lý upload. Các
  worker khác giữ `df` cũ tối đa **300 giây** (TTL) → xếp hạng sai trong cửa sổ đó.
  Hiện chạy 1 process nên không thấy.
- **Không có eviction theo user**: cache giữ mọi user từng truy vấn, làm mới khi
  hết TTL nhưng không xoá. Với nhiều user, RAM tăng dần.
- **Cold start đắt**: lần đầu của mỗi user là một `SELECT document` toàn bộ chunk
  của user đó. 370 chunk thì không sao; 100k chunk thì phải tính lại.

### 6.3 Tách từ tiếng Việt xử lý thế nào?

Không có tách từ tiếng Việt thật. Pipeline là: bỏ dấu → cắt theo khoảng trắng/ký tự
lạ → bỏ token 1 ký tự. Tức là tách theo **âm tiết**.

Hệ quả cụ thể:

- "cao tốc" → `cao` + `toc`. Hai token này xuất hiện ở rất nhiều ngữ cảnh khác, nên
  tín hiệu bị loãng so với coi "cao tốc" là một từ.
- "Hòn Khoai" → `hon` (df 96) + `khoai` (df 3): may mắn còn một âm tiết hiếm.
- Từ chức năng ngắn sau khi bỏ dấu có thể thành "hiếm": `gì` → `gi` (df 5), `ùn` →
  `un`. Đo được: #1 và #6 lấy `gi` làm token hiếm, nhưng không chunk nào khớp.
- Tiếng Anh không stemming: `motorcycles` (df 1) không khớp `motorcycle`.

Điểm mạnh: query và corpus dùng **cùng một** hàm, nên `df` không nói dối. Muốn
tách từ thật phải thêm thư viện (`underthesea`, `pyvi`), và khi đó phải chạy lại
`df` cho toàn corpus.

## 7. Chỗ mình không chắc / cần bạn kiểm tra

1. **Corpus nhỏ làm hybrid tắt âm thầm.** Ngưỡng là `0.02 × N`. Nếu user có 49
   chunk, ngưỡng = 0.98 < 1, mà `df` là số nguyên ≥ 1 → **không token nào đủ điều
   kiện**, lexical rỗng, hybrid = dense. Dưới 50 chunk thì tính năng này không tồn
   tại. Cần quyết định: đổi sang `max(1, ratio×N)` hay chấp nhận.
2. **`score = 1 - distance` giả định cosine.** Code không nói rõ `distance_strategy`
   ở `PGVector`; nếu ai đó đổi sang L2 thì `score` mất nghĩa "cao = tốt". Nên kiểm
   tra và ghi chú tại `pgvector_store.py`.
3. **`score_threshold` giờ không được dùng ở đâu cả.** Engine mới không lọc theo
   ngưỡng; trước đây `get_retriever` truyền nó xuống vectorstore (dù đặt 0.0 nên
   là no-op). Hiện đổi `score_threshold` trong `.env` sẽ không có tác dụng gì.
4. **`n_docs` thực chất là số chunk**, không phải số tài liệu. Tên gây hiểu nhầm,
   và docstring trong `ports.py` cũng ghi "số chunk". Không sai số học, chỉ sai tên.
5. **Chưa có test end-to-end cho multi-tenancy.** Muốn chắc, cần một test chạy hai
   user thật trên DB (hoặc ít nhất test adapter với store thật).
6. **`/chat` vẫn chạy đồng bộ trong endpoint async** — retrieval + LLM blocking.
   Không thuộc phạm vi tài liệu này, nhưng nó ảnh hưởng tới "độ trễ" nếu Bước 2
   thêm một lần gọi LLM để dịch.
7. **`chunk_id = sha1(text)[:12]`**: hai file có nội dung trùng nhau sẽ ra cùng id.
   Hiện không dùng để định danh duy nhất nên chưa gây lỗi, nhưng đừng dùng nó làm
   khoá nếu sau này cần.
