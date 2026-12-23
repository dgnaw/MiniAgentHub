# Backend README - FastAPI + LangChain RAG

![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-API-009688?logo=fastapi&logoColor=white)
![LangChain](https://img.shields.io/badge/LangChain-RAG-1C3C3C)
![Supabase](https://img.shields.io/badge/Supabase-Storage%20%26%20PGVector-3ECF8E)

> Backend xử lý ingest tài liệu từ Supabase Storage, build vector store trên PostgreSQL + pgvector, truy hồi ngữ cảnh và sinh câu trả lời cho chatbot.

## Tổng Quan Backend & RAG Pipeline

Backend hiện được tổ chức theo pipeline khá rõ:

| Bước | File | Mô tả |
| --- | --- | --- |
| Config | `src/config.py` | Đọc biến môi trường và cấu hình chung |
| Ingestion | `src/ingestion.py` | Download file từ Supabase Storage, load, split chunk, embed, ghi vào PGVector |
| Retriever | `src/retrieval/` + `src/retrieval_factory.py` | Retrieval Engine (dense + lexical, lọc theo `user_id`); factory là nơi duy nhất đọc `settings` |
| LLM | `src/llm_service.py` | Khởi tạo Groq LLM và prompt template |
| Chain | `src/pipeline.py` | Ghép retriever + prompt + LLM + parser |
| API | `src/api/routes/chat.py` | `/api/chat` và `/api/upload` |
| App | `src/main.py` | FastAPI app + lifespan |

## Kiến Trúc Xử Lý

```mermaid
flowchart LR
    U[User] -->|upload file| SB[(Supabase Storage)]
    SB --> DL[load_documents\nuser_id + file_name]
    DL --> SPLIT[split_documents]
    SPLIT --> EMBED[HuggingFaceEmbeddings]
    EMBED --> PG[(PostgreSQL + pgvector\nfilter user_id)]
    Q[User question] --> RET[Retriever]
    PG --> RET
    RET --> CTX[Context]
    CTX --> PROMPT[Prompt Template]
    Q --> PROMPT
    PROMPT --> GROQ[Groq LLM]
    GROQ --> OUT[Answer]
```

## Cấu Hình Môi Trường

Backend đọc `.env` ở root project qua `pydantic-settings`.

```env
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=qwen/qwen3.8-27b
EMBEDDING_MODEL=BAAI/bge-m3
EMBEDDING_DEVICE=cpu
CHUNK_SIZE=1200
CHUNK_OVERLAP=200
TOP_K=5
SCORE_THRESHOLD=0.5          # hiện CHƯA dùng: retrieve() không lọc theo ngưỡng điểm
DATABASE_URL=postgresql://... # Supabase Postgres (pgvector)
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key # server-only, tuyệt đối không expose
```

### Supabase Storage — Service Role Key

Backend dùng `supabase_admin` (service_role_key) để upload file lên Storage
thay vì anon_key, vì:
- RLS policy trên Storage chặn anon_key
- Backend enforce path isolation bằng code: `user_id/filename`
- Service key chỉ dùng server-side, không bao giờ expose ra client

Lưu ý: SUPABASE_SERVICE_KEY phải giữ bí mật tuyệt đối, không commit lên git.

### `venv` và chạy server

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn src.main:app --reload
```

## API Chính

| Method | Endpoint | Mục đích |
| --- | --- | --- |
| `POST` | `/api/chat` | Nhận câu hỏi và trả lời từ chain |
| `POST` | `/api/upload` | Upload tài liệu mới rồi rebuild index |

### `/api/chat`

- Nếu chain chưa sẵn sàng hoặc không có tài liệu, backend trả fallback message thay vì ném lỗi.
- Endpoint dùng `Depends(get_chain)` để lấy chain từ `src/dependencies.py`.

### `/api/upload`

- Chỉ nhận `.txt`, `.pdf`, `.docx`.
- File được upload lên Supabase Storage bucket `documents` tại path `{user_id}/{file_name}` (upsert / ghi đè file trùng tên) qua client `supabase_admin` (service_role_key).
- Sau khi upload lưu cloud, backend gọi `load_or_build(user_id, [file_name])`: download file từ Storage, split chunk, gắn metadata `user_id` + `file_name`, xoá vector cũ của file đó rồi thêm vào PGVector.
- `load_documents(user_id, file_name)` ghi file ra temp (dùng `tempfile`) rồi load để tương thích `PyPDFLoader`/`Docx2txtLoader`/`TextLoader`; file tạm được dọn trong `finally` → stateless, không phụ thuộc máy.

## Dòng Chạy Quan Trọng

```python
load_or_build(user_id=current_user.id, files_to_rebuild=[file.filename])
get_or_create_rag_chain.cache_clear()
```

- Chain được build/cache theo `user_id` trong `src/pipeline.py`; sau khi upload file, `cache_clear()` buộc chain rebuild để dữ liệu mới xuất hiện ngay.

## Nhật Ký Phát Triển & Lỗi Đã Gặp

### 1) User chưa upload document

**Triệu chứng:** gọi `/api/chat` nhưng user chưa upload file nào thì chain không thể tạo.

**Fix:** `load_or_build()` trả `None` khi không có document, và `get_or_create_rag_chain()` cũng trả `None` tương ứng. Ở route chat, nếu `chain is None` thì trả message hướng dẫn user upload file trước.

**Bài học:** RAG backend nên fail mềm. Không có tài liệu thì UI vẫn sống, chỉ cần trả fallback rõ ràng cho user.

### 2) Thiết kế multi-tenancy bằng PGVector

**Mục tiêu:** mỗi user chỉ truy hồi tài liệu của chính họ.

**Thiết kế đề xuất:**

| Thành phần | Ý tưởng |
| --- | --- |
| `user_id` | Gắn vào metadata của từng chunk |
| Vector store | Chuyển từ FAISS local sang PostgreSQL + pgvector |
| Query filter | Lọc theo `user_id` khi retrieve |
| Upload flow | Index tài liệu theo chủ sở hữu thay vì index chung |

**Bài học:** với bài toán nhiều người dùng, vector store local phù hợp demo nhưng không đủ cho production vì thiếu isolation và quản trị quyền truy cập.

### 3) Triển khai Multi-tenancy & Quản lý vòng đời dữ liệu

**Mục tiêu:** Đảm bảo mỗi user chỉ truy vấn được dữ liệu của chính họ và có thể cập nhật/xóa file riêng mà không ảnh hưởng đến người khác, đồng thời khắc phục lỗi `Collection not found`.

#### Nguyên tắc *Gắn nhãn & Lọc* (Tag & Filter)

Thay vì tạo nhiều collection (gây khó quản lý), ta sử dụng một collection chung (`documents`) và phân tách dữ liệu bằng metadata.

* **Khi Upload (Ingestion):** Bắt buộc gắn `user_id` và `file_name` vào metadata của từng chunk.
* **Khi Query (Retrieval):** Bắt buộc truyền filter chứa `user_id` vào hàm tìm kiếm. PostgreSQL sẽ tự động loại bỏ các kết quả không thuộc về user đó ở tầng database.

#### Quy trình xử lý khi User Upload/Update file

Để tránh lỗi `Collection not found` (do xóa collection rồi vẫn cố ghi vào) và đảm bảo dữ liệu không bị trùng lặp khi user upload lại file cũ, ta áp dụng quy trình **Xóa theo điều kiện → Thêm mới**:

1. **Nhận request:** User upload file `A.pdf`. Hệ thống xác định `user_id` và `file_name`.
2. **Dọn dẹp (Clean up):** Thực hiện xóa các vector cũ trong collection `documents` thỏa mãn điều kiện:

   * `user_id = X`
   * `file_name = 'A.pdf'`
3. **Lưu ý quan trọng:** Không dùng `vectorstore.delete_collection()` vì nó xóa cả bảng chứa dữ liệu của mọi người. Chỉ xóa các dòng (`rows`) thỏa mãn điều kiện.
4. **Index mới:** Chia nhỏ file mới, gắn metadata (`user_id`, `file_name`) và thêm vào collection chung.

#### Cập nhật Code mẫu (Implementation Details)

Hàm hỗ trợ xóa dữ liệu cũ của một file (**Raw SQL**):

Do `langchain_postgres` chưa hỗ trợ sẵn hàm `delete_by_metadata` mạnh mẽ trong mọi phiên bản, ta nên dùng câu lệnh **SQL** trực tiếp qua engine kết nối để đảm bảo hiệu năng và chính xác.

```python
from sqlalchemy import text

def delete_user_file_vectors(vectorstore, user_id: str, file_name: str):
    """
    Xóa các vector thuộc về user_id và file_name cụ thể.
    Không xóa toàn bộ collection, chỉ xóa dữ liệu của riêng user đó.
    """
    with vectorstore._engine.connect() as conn:
        statement = text("""
            DELETE FROM langchain_pg_embedding
            WHERE collection_id = (
                SELECT uuid
                FROM langchain_pg_collection
                WHERE name = :coll_name
            )
            AND cmetadata->>'user_id' = :uid
            AND cmetadata->>'file_name' = :fname
        """)

        conn.execute(
            statement,
            {
                "coll_name": "documents",
                "uid": user_id,
                "fname": file_name,
            }
        )
        conn.commit()
```

#### Thiết lập Supabase Storage (bucket + RLS)

Backend upload qua `supabase_admin` (service_role_key) nên **không bị RLS chặn** (service key bypass RLS). Tuy nhiên nên vẫn tạo bucket private + policy để chặn client truy cập trực tiếp bằng anon_key:

- Tạo bucket `documents` (private) trong Supabase → Storage.
- Trong SQL Editor, thêm policy trên `storage.objects`:

```sql
-- Cho phép user upload file vào thư mục riêng của mình
create policy "own_insert" on storage.objects
  for insert with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Cho phép user đọc file của chính mình
create policy "own_select" on storage.objects
  for select using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
```

#### Luồng API Upload hoàn chỉnh

```python
@router.post("/upload")
async def upload(file: UploadFile = File(...), current_user = Depends(deps.get_current_user)):
    # 1. Validate định dạng
    if Path(file.filename).suffix.lower() not in {".txt", ".pdf", ".docx"}:
        raise HTTPException(status_code=400, detail="Invalid file type")

    file_content = await file.read()

    # 2. Lưu file lên Supabase Storage (dùng supabase_admin / service_role_key để bypass RLS)
    #    path phải trùng với path download trong load_documents: {user_id}/{file_name}
    deps.supabase_admin.storage.from_("documents").upload(
        path=f"{current_user.id}/{Path(file.filename).name}",
        file=file_content,
        file_options={"upsert": "true"},
    )

    # 3. Ingest từ cloud: download -> split -> embed -> thêm vào PGVector
    load_or_build(user_id=current_user.id, files_to_rebuild=[Path(file.filename).name])
    get_or_create_rag_chain.cache_clear()

    return {"message": f"File {file.filename} uploaded successfully."}
```

> Lưu ý: `upsert` phải truyền **chuỗi** `"true"`, không phải bool `True` — nếu truyền bool, storage3 chuyển thẳng thành header `x-upsert` và httpx ném lỗi `TypeError: Header value must be str or bytes`.

Trong đó `load_documents(user_id, file_name)` (tại `src/ingestion.py`):

- Download bytes từ Storage, ghi ra temp file (`tempfile.NamedTemporaryFile`).
- Chọn loader theo đuôi file và đọc; file tạm được `os.unlink` trong `finally` → **stateless**, máy backend không còn giữ cache file.

#### Luồng API Chat (Query có lọc)

```python
@app.post("/chat")
async def chat(
    query: str,
    current_user: User = Depends(get_current_user)
):
    vectorstore = connect_to_pgvector()

    # BẮT BUỘC: Lọc theo user_id để đảm bảo an toàn dữ liệu
    # Nếu không có filter này, user có thể truy vấn dữ liệu của người khác
    filter_criteria = {
        "user_id": current_user.id
    }

    docs = vectorstore.similarity_search(
        query=query,
        k=4,
        filter=filter_criteria
    )

    # ... gửi docs vào LLM và trả lời
```

#### Tổng kết lợi ích

| Vấn đề cũ                                       | Giải pháp mới                                         |
| ----------------------------------------------- | ----------------------------------------------------- |
| `delete_collection()` xóa hết dữ liệu mọi người | `DELETE WHERE` chỉ xóa dữ liệu của 1 user/file cụ thể |
| Lỗi `ValueError: Collection not found`          | Giữ nguyên bảng, chỉ thao tác trên các dòng dữ liệu   |
| Rò rỉ dữ liệu giữa các user                     | Chặn bằng `filter` ở tầng truy vấn                    |
| Khó quản lý khi có hàng nghìn user              | Chỉ cần 1 collection duy nhất, dễ mở rộng             |

**Bài học:** Multi-tenancy nên được thiết kế bằng cách dùng một collection chung kết hợp với metadata (`user_id`, `file_name`) và filter ở tầng retrieval. Khi cập nhật file, chỉ xóa các vector thuộc đúng user và file đó thay vì xóa toàn bộ collection.

### 4) Lỗi upload: sai path giữa upload và download

**Triệu chứng:** `/api/upload` trả 500, hoặc upload tưởng thành công nhưng dữ liệu không ingest được.

**Nguyên nhân:** path upload và path download không thống nhất.

- Upload (trong route) trước đây dùng `path=file_path` — chỉ có tên file, đẩy lên gốc bucket.
- Download (trong `load_documents`) luôn tìm tại `{user_id}/{file_name}`.

→ File upload xuống `documents/<file>.pdf` nhưng load lại tìm `documents/<user_id>/<file>.pdf` → không gặp nhau.

**Fix:** upload cũng phải dùng `path=f"{current_user.id}/{file_path}"`, đồng thời dùng `Path(file.filename).name` (đã sanitize) cho cả upload lẫn `files_to_rebuild`.

**Bài học:** mọi đường dẫn file trong Storage phải là một **schema duy nhất** (`{user_id}/{file_name}`), và phải được dùng đồng bộ ở tất cả các bước upload/download.

### 5) Lỗi upload: `TypeError: Header value must be str or bytes, not <class 'bool'>`

**Triệu chứng:** `/api/upload` trả 500 với traceback trong `httpx` khi merge headers.

**Nguyên nhân:** `file_options={"upsert": True}` truyền bool, storage3 chuyển thẳng `True` thành header `x-upsert: True`; httpx từ chối header không phải str/bytes.

**Fix:** truyền chuỗi `file_options={"upsert": "true"}`.

**Bài học:** khi truyền option biến thành HTTP header cho storage3, phải dùng **string** (`"true"`/`"false"`), không dùng bool Python.

### 6) RLS chặn anon_key → phải dùng service_role_key

**Triệu chứng:** upload qua anon_key bị RLS chặn (403) dù đã thêm policy `own_insert`/`own_select`.

**Nguyên nhân:** policy yêu cầu `(storage.foldername(name))[1] = auth.uid()::text` — tức folder đầu tiên phải là `user_id`. Backend enforce path isolation bằng code ở tầng route, nhưng storage vẫn áp RLS lên anon_key.

**Fix:** dùng client `supabase_admin` (service_role_key) để upload; RLS không áp dụng cho service key. Path vẫn giữ schema `{user_id}/{file_name}` và `user_id` được lấy từ token đã verify trong `get_current_user` — không bao giờ tin `file.filename`.

**Bài học:** service_role_key bypass mọi RLS nên chỉ dùng server-side; backend phải tự enforce path isolation và không expose key ra client.

## Kiến Thức Nền Tảng

### 7) IoC và DI trong lập trình

**Vấn đề gốc:** nếu một class tự tạo dependency bên trong nó, class đó bị dính chặt
vào đúng một implementation.

```python
# Cách dở: engine tự new mọi thứ
class RetrievalEngine:
    def __init__(self):
        self.embedder = HuggingFaceEmbedder(...)    # dính bge-m3
        self.store = PgVectorStore(connect())       # dính PGVector
```

Hệ quả:

- Muốn test phải có Postgres thật + model thật → test chậm, dễ đỏ vì lý do ngoài code.
- Muốn đổi sang OpenAI embedding thì phải sửa `engine.py`.
- Class vừa **điều phối** vừa **khởi tạo** — hai trách nhiệm dính vào nhau.

**DI (Dependency Injection) — kỹ thuật:** đưa dependency từ ngoài vào qua constructor.

```python
class RetrievalEngine:
    def __init__(self, embedder, store, stats, ...):
        self._embedder = embedder
        self._store = store
        self._stats = stats
```

Engine giờ chỉ biết "có một thứ biết embed query", không biết đó là HuggingFace hay
OpenAI. Test truyền `FakeEmbedder` / `FakeStore` / `FakeStats` (`tests/test_engine.py`)
→ chạy trong 0.5s, không cần DB.

**IoC (Inversion of Control) — nguyên tắc:** đảo chiều "ai tạo ra ai". Trước đây engine
chủ động đi lấy dependency; giờ nó bị động nhận vào. Quyền chọn implementation chuyển
ra tầng ngoài.

Tầng ngoài đó gọi là **composition root** — chỗ duy nhất biết lắp ráp thật:

```python
# src/retrieval_factory.py
@lru_cache(maxsize=1)
def _get_engine() -> RetrievalEngine:
    vectorstore = connect_to_pgvector()
    return RetrievalEngine(
        embedder=HuggingFaceEmbedder(vectorstore.embeddings),
        store=PgVectorStore(vectorstore),
        stats=PostgresCorpusStats.from_engine(vectorstore._engine),
        ...
    )
```

Nhờ vậy `src/retrieval/` không import `settings`, không biết PGVector. Bê package sang
project khác chỉ cần viết một factory tương tự.

Ba cơ chế bổ trợ đang có trong dự án:

| Cơ chế | Ở đâu | Vai trò |
| --- | --- | --- |
| `Protocol` | `src/retrieval/ports.py` | Định nghĩa "hợp đồng"; không cần kế thừa, chỉ cần có đúng method (duck typing) |
| `@lru_cache` | `retrieval_factory._get_engine` | Biến factory thành singleton — model nặng chỉ load một lần |
| `Depends(...)` | FastAPI routes | DI do framework làm hộ: route khai báo cần gì, FastAPI truyền vào |

**Phân biệt nhanh:**

- **DI** trả lời *làm thế nào*: truyền object vào thay vì tự tạo.
- **IoC** là *triết lý*: quyền điều khiển nằm ở ngoài — framework/factory gọi code của
  bạn, chứ không phải code bạn đi gọi framework.
- DI là cách phổ biến nhất để làm IoC, nhưng không phải cách duy nhất (callback, hook,
  event loop cũng là IoC).

**Bài học:** nếu một class vừa tạo dependency vừa dùng nó, hãy tách phần tạo ra ngoài.
Engine giữ logic, factory giữ lựa chọn implementation.

### 8) Lambda và hàm ẩn danh nói chung trong lập trình

**Định nghĩa:** `lambda` tạo một hàm **không có tên**, chỉ chứa **một biểu thức**, và
tự trả về giá trị của biểu thức đó (không cần `return`).

```python
double = lambda x: x * 2          # tương đương def double(x): return x * 2
sorted(chunks, key=lambda c: c.score)
```

Lambda không phải "hàm đặc biệt" — nó chỉ là cú pháp viết tắt cho `def`. Giá trị thật
của nó: **truyền hành vi như dữ liệu**, tức là hàm có thể là tham số của hàm khác.

**Trong dự án này — chỗ dễ thắc mắc nhất:**

```python
# src/retrieval/engine.py
rare = rare_query_tokens(
    query_used,
    lambda token: self._stats.df(user_id, token),   # <- lambda
    n_docs=self._stats.n_docs(user_id),
    ...
)
```

| Bên cần | Bên có |
| --- | --- |
| `rare_query_tokens` muốn hàm `df(token) -> int` | `PostgresCorpusStats.df(user_id, token)` cần **hai** tham số |
| `lexical.py` không được phép biết `user_id` | `user_id` chỉ tồn tại ở tầng engine |

Lambda làm cầu nối: nó **khóa** `user_id` lại, biến hàm 2 tham số thành hàm 1 tham số.

```python
# Tương đương, viết bằng def:
def df_cua_user(token: str) -> int:
    return self._stats.df(user_id, token)

rare = rare_query_tokens(query_used, df_cua_user, ...)

# Hoặc bản "có tên" của cùng ý tưởng:
from functools import partial
rare = rare_query_tokens(query_used, partial(self._stats.df, user_id), ...)
```

**Closure — tại sao lambda trên "nhớ" được `user_id`:** hàm con giữ tham chiếu tới biến
của hàm cha, kể cả sau khi hàm cha đã return. Đây cũng là nguồn của lỗi kinh điển:

```python
fns = [lambda: i for i in range(3)]
[f() for f in fns]        # [2, 2, 2] — không phải [0, 1, 2]
# cả 3 lambda cùng trỏ tới MỘT biến i; đến lúc gọi thì i đã bằng 2
```

Sửa bằng tham số mặc định để "chụp" giá trị ngay lúc tạo: `lambda i=i: i`.

**Khi nào KHÔNG nên dùng:**

- Logic dài hơn một biểu thức (lambda không chứa `if`/`for`/gán dạng statement).
- Cần tái sử dụng, hoặc cần tên để traceback dễ đọc.
- Cần docstring hoặc type hint rõ ràng.
- PEP 8: không gán lambda cho biến (`f = lambda ...`) — hãy viết `def`.

**Một chỗ dễ nhầm trong repo:** `RunnableLambda` trong `src/pipeline.py` **không phải**
Python `lambda`. Nó là class của LangChain, bọc một hàm bất kỳ thành một mắt trong
chain. Tên chỉ mượn ý "hàm".

**Bài học:** lambda hữu ích nhất khi hàm chỉ dùng **một lần**, ngắn, và cần "khóa" vài
biến của ngữ cảnh xung quanh (như `user_id`). Khi nó cần tên, cần test riêng, hoặc dài
quá một dòng — đó là lúc viết `def`.


## Quick Commands

```bash
# Run backend
uvicorn src.main:app --reload

# Rebuild index via CLI entrypoint nếu dự án có hỗ trợ
python chatbot.py --rebuild-index
```
