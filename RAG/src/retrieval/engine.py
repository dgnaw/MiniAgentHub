"""PORT & ADAPTER architecture:
engine.py chỉ biết làm việc với các "hợp đồng" chung trong ports.py
Điều phối: dense lấy ứng viên -> lexical xếp lại -> RRF -> cắt còn k.

adapters/ chứa code triển khai thực tế. 
Nếu sau này không dùng HuggingFace nữa mà chuyển sang OpenAI,
-> Viết một file adapter mới openai_embedder.py cắm vào cổng Embedder mà engine.py không cần đổi một dòng code nào!
"""

import time
from dataclasses import replace
from typing import Sequence

from langsmith import get_current_run_tree, traceable

from src.retrieval.lexical import lexical_rankings, rare_query_tokens, rrf_fuse
from src.retrieval.ports import ChunkStore, CorpusStats, Embedder, QueryTransformer
from src.retrieval.types import Chunk, RetrievalResult

def _identity(query: str) -> str:
    return query


class RetrievalEngine:
    """
    Sync, không global mutable: mọi phụ thuộc vào qua constructor.
    Điểm tựa để truy xuất tài nguyên đã khởi tạo từ __init__
    Khi ứng dụng bật lên, phương thức __init__ chạy đúng một lần để nạp các mô hình nặng và mở kết nối CSDL, sau đó gán chúng vào đối tượng qua tiền tố self. (ví dụ: self._embedder, self._store).
    Tham số self đóng vai trò như một địa chỉ trỏ thẳng về đối tượng đó trong bộ nhớ RAM.
    Nhờ có self, hàm retrieve() mới biết đường lấy đúng self._embedder và self._store đã được nạp sẵn ra để làm việc, thay vì phải khởi tạo lại từ đầu.
    """

    def __init__(
        self,
        *,
        # Dependency injection: các cổng (ports) của Retrieval Engine
        # Dùng self để lưu lại các kết nối với các cổng này để tốc độ truy xuất nhanh hơn, không cần tạo lại mỗi lần gọi retrieve.
        embedder: Embedder,
        store: ChunkStore,
        stats: CorpusStats,
        transformer: QueryTransformer | None = None,
        hybrid_enabled: bool = True,
        max_df_ratio: float = 0.02,
        rrf_k: int = 60,
        digit_weight: float = 2.0,
    ) -> None:
        self._embedder = embedder
        self._store = store
        self._stats = stats
        self._transformer = transformer or _identity
        self._hybrid_enabled = hybrid_enabled
        self._max_df_ratio = max_df_ratio
        self._rrf_k = rrf_k
        self._digit_weight = digit_weight

    # Orchestrator của hệ thống: dense lấy ứng viên -> lexical xếp lại -> RRF -> cắt còn k.
    """
    Hàm retrieve() giống như một Dây chuyền phân loại trái cây tự động:
    Bộ quét (_embedder): Chiếu tia X xác định kích thước và độ ngọt của trái cây.
    Cánh tay robot (_store.search): Gắp ra 20 quả tốt nhất từ kho chứa mang ra băng chuyền.
    Bộ soi vỏ (lexical & rrf): Kiểm tra xem những quả này có tem mã số độc lạ không. Quả nào vừa to vừa có tem chuẩn sẽ được đẩy lên vị trí ưu tiên cao nhất.
    Máy dán nhãn (replace): Dán tem thứ hạng #1, #2, #3 lên vỏ quả và đóng vào hộp gửi cho khách hàng.
    """
    @traceable(run_type="retriever", name="HybridRetrievalEngine")
    def retrieve(
        self,
        query: str,
        *,
        user_id: str,
        k: int = 5,
        candidates: int = 20,
    ) -> RetrievalResult:
        # Hàm bấm giờ để đo thời gian thực hiện các bước trong quá trình truy xuất.
        # Transform để xử lý câu hỏi ban đầu, ví dụ như dịch sang ngôn ngữ khác, chuẩn hoá, v.v.
        started = time.perf_counter()
        query_used = self._transformer(query)

        # Embed để chuyển đổi query thành vector ngữ nghĩa.
        vector = self._embedder.embed_query(query_used)
        after_embed = time.perf_counter()

        # Bật hybrid thì phải lấy dư: lexical chỉ có thể xếp lại những gì đã có.
        # Hybrid bật thì lấy 20 candidates, hybrid tắt thì chỉ lấy k=5 candidates.
        limit = max(k, candidates) if self._hybrid_enabled else k
        found = list(self._store.search(vector, user_id=user_id, limit=limit))
        after_search = time.perf_counter()

        """
        Nếu bật hybrid thì lọc token hiếm trong query, xếp lại theo lexical, sau đó RRF fuse với dense (lexical.py).
        Nếu không bật hybrid thì chỉ lấy dense.
        """
        
        # Tách timing: rare_query_tokens gọi stats.df() -> có thể chạm DB/cache,
        # nên đo riêng khỏi phần xếp hạng thuần CPU (lexical + RRF).
        rare: list[str] = []
        lexical: list[int] = []
        after_stats = after_search
        if self._hybrid_enabled:
            rare = rare_query_tokens(
                query_used,
                lambda token: self._stats.df(user_id, token),
                n_docs=self._stats.n_docs(user_id),
                max_df_ratio=self._max_df_ratio,
            )
            after_stats = time.perf_counter()
            lexical = (
                lexical_rankings(found, rare, digit_weight=self._digit_weight)
                if rare
                else []
            )
            fused = rrf_fuse(
                list(range(len(found))), lexical, rrf_k=self._rrf_k
            )
            ranked = [found[idx] for idx, _ in fused[:k]]
            strategy = "dense+lexical"
        else:
            ranked = found[:k]
            strategy = "dense"

        # Gán rank mới cho từng chunk, bắt đầu từ 1. Lưu lại thời gian sau khi xếp hạng.
        # Vì trong types.py Chunk là frozen dataclass nên immutable, phải dùng replace để tạo 1 bản sao với rank mới
        after_rank = time.perf_counter()
        chunks: Sequence[Chunk] = tuple(
            replace(chunk, rank=rank) for rank, chunk in enumerate(ranked, start=1)
        )

        timings = {
            "embed": (after_embed - started) * 1000,
            "search": (after_search - after_embed) * 1000,
            "stats": (after_stats - after_search) * 1000,
            "rank": (after_rank - after_stats) * 1000,
        }
        
        # Ghi đủ dữ kiện để đọc một trace là biết vì sao thứ hạng đổi:
        # token nào bị coi là hiếm, lexical xếp index nào, chunk nào lên/xuống.
        run_tree = get_current_run_tree()
        if run_tree:
            dense_rank_by_id = {
                chunk.chunk_id: i for i, chunk in enumerate(found, start=1)
            }
            run_tree.add_metadata(
                {
                    "retrieval_strategy": strategy,
                    "hybrid_enabled": self._hybrid_enabled,
                    "top_k": k,
                    "candidates_limit": limit,
                    "candidate_count": len(found),
                    "retrieved_count": len(chunks),
                    "query_used": query_used,
                    "rare_tokens": rare,
                    "lexical_ranked_idx": lexical,
                    "rrf_k": self._rrf_k,
                    "rank_moves": [
                        {
                            "chunk_id": chunk.chunk_id,
                            "source": chunk.source,
                            "dense_rank": dense_rank_by_id.get(chunk.chunk_id),
                            "final_rank": chunk.rank,
                            "score": chunk.score,
                        }
                        for chunk in chunks
                    ],
                    "timings_ms": timings,
                }
            )

        # Kết quả trả về bao gồm các chunk đã xếp hạng, query đã dùng, chiến lược truy xuất, và thời gian thực hiện từng bước.
        return RetrievalResult(
            chunks=chunks,
            query_used=query_used,
            strategy=strategy,
            timings_ms=timings,
        )

    # Hàm được gọi sau khi ingest/xoá tài liệu để xoá cache của user, tránh xếp hạng sai do df cũ.
    def invalidate_corpus_stats(self, user_id: str) -> None:
        """Gọi ngay sau khi ingest/xoá tài liệu: df cũ sẽ xếp hạng sai."""
        self._stats.invalidate(user_id)
