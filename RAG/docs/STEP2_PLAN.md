# Bước 2 — Cross-lingual (kế hoạch)

> Trạng thái: **kế hoạch, chưa sửa code**. Tài liệu này chỉ ghi lại căn cứ đo,
> phương án, file sẽ chạm và rủi ro. Đọc kèm `docs/hybrid-code-tour.md`.

## TL;DR

1. Ablation 6 câu `cross-lingual`: dense **1/6 = 0.167** · lexical-only **0/6 = 0.000**
   · hybrid **1/6 = 0.167**. Tín hiệu từ vựng không đóng góp gì, đúng như dự đoán.
2. Nhưng đo thêm thì thấy chunk đáp án (PDF tiếng Anh) đứng **dense rank
   12, 3, 10, 17, 20, 35 trên 370** — bge-m3 **có** bắc được cầu Việt→Anh. Vấn đề
   không phải embedding.
3. Và top-1 của #1, #3 là chunk **tiếng Việt đã trả lời đúng** nội dung câu hỏi,
   nhưng anchor chỉ trỏ vào chunk PDF nên bị chấm MISS. Phép đo đang sai ở đây.
4. Kết luận: nút thắt thật là (a) chất lượng annotation và (b) cạnh tranh giữa 370
   chunk, không phải "cross-lingual". Vì vậy thứ tự làm nên đảo lại.
5. Đề xuất: **A. sửa eval** → **B. tăng candidates + chống trùng nguồn** →
   **C. dịch query** (chỉ khi A/B không đủ) → **D. đổi embedding** (cuối cùng).

## 1. Bước 2 định làm gì

Mục tiêu ban đầu: kéo nhóm `cross-lingual` từ 0.167 lên, **không** làm giảm các
nhóm còn lại. Cơ chế dự kiến: thêm một `QueryTransformer` trước `Embedder` (cổng
đã có trong `src/retrieval/ports.py`), để query tiếng Việt được dịch/chuẩn hoá
trước khi embed.

Sau khi đo (mục 2–4), kế hoạch được điều chỉnh thành 4 hạng mục A–D ở mục 5, làm
theo đúng thứ tự đó. Việc "dịch query" tụt xuống hạng C vì bằng chứng cho thấy
embedding không phải nút thắt.

## 2. Căn cứ 1 — ablation nhóm cross-lingual

Cách đo: 6 câu `kind = cross-lingual` (#1–#6). Với mỗi câu lấy dense top-20, rồi
so ba cách xếp hạng trên **cùng 20 ứng viên đó**:

- **dense-only**: giữ nguyên thứ tự cosine.
- **lexical-only**: chỉ xếp theo số token hiếm khớp (bỏ hẳn dense). Đây là bản
  "best case" cho lexical vì ứng viên đã là top-20 dense.
- **hybrid**: RRF(dense, lexical) — đúng như production.

| Cách xếp hạng | recall@5 | Câu trúng |
|---|---|---|
| dense-only | **0.167** | #2 (rank 3) |
| lexical-only | **0.000** | không câu nào |
| hybrid | **0.167** | #2 (rank 3) |

Chi tiết từng câu:

| # | token hiếm của query | chunk có điểm lexical | dense | lexical-only | hybrid |
|---|---|---|---|---|---|
| 1 | `gi` (df 5) | 0 | MISS | MISS | MISS |
| 2 | – | 0 | 3 | MISS | 3 |
| 3 | `un` | 5 | MISS | MISS | MISS |
| 4 | – | 0 | MISS | MISS | MISS |
| 5 | – | 0 | MISS | MISS | MISS |
| 6 | `gi` (df 5) | 0 | MISS | MISS | MISS |

Hai điều đáng chú ý:

- 4/6 câu **không có token hiếm nào khớp chunk nào** → danh sách lexical rỗng →
  RRF trả lại đúng thứ tự dense. Hybrid không thể cải thiện, và cũng không thể
  làm hỏng. Đây là lý do nhóm này đứng yên ở 0.167 qua mọi cấu hình.
- Token hiếm duy nhất tìm được lại là rác: `gì` → `gi` (bỏ dấu) và `ùn` → `un`.
  Đây là hạn chế của tách token theo âm tiết, xem `docs/hybrid-code-tour.md` §6.3.

## 3. Căn cứ 2 — chunk đáp án đứng thứ mấy trên toàn corpus

Đo dense trên **toàn bộ 370 chunk** (không cắt top-20):

| # | dense rank của chunk PDF chứa đáp án |
|---|---|
| 1 | 12 / 370 |
| 2 | 3 / 370 |
| 3 | 10 / 370 |
| 4 | 17 / 370 |
| 5 | 20 / 370 |
| 6 | 35 / 370 |

Đọc bảng này:

- 5/6 câu có đáp án **nằm trong top-20**. Embedding hoàn toàn "hiểu" câu hỏi tiếng
  Việt và chunk tiếng Anh. Vậy "cross-lingual" không phải nguyên nhân.
- Nguyên nhân là **cạnh tranh**: 370 chunk, trong đó 122 chunk `ha_noi` và 21 chunk
  `giao_thong`, cùng nói về giao thông Việt Nam nên chiếm hết top-5.
- #6 ở rank 35 > 20: riêng câu này cần ngân sách ứng viên lớn hơn mới có mặt.

## 4. Căn cứ 3 — anchor một-đáp-án đang chấm oan

Top-1 thật của #1 (`wiki_giao_thong_viet_nam.txt`, score 0.7105):

> "Ở Việt Nam, xe mô tô và xe gắn máy vẫn là phương tiện di chuyển chủ yếu của
> người dân."

Đây là câu trả lời đúng cho "phương tiện giao thông phổ biến nhất". Top-2 của #3
(`wiki_ha_noi.txt`, score 0.6315) cũng nêu đúng nguyên nhân ùn tắc. Nhưng eval chỉ
chấp nhận anchor lấy từ PDF tiếng Anh, nên cả hai bị tính MISS.

Hệ quả: **0.167 có thể là số đo sai, không phải năng lực sai.** Cần bạn đọc tay 6
câu để xác nhận trước khi tiêu công sức cho Bước 2 (xem §8).

## 5. Phương án, file chạm, vì sao nghĩ sẽ cải thiện

### A. Sửa phép đo (làm trước, rẻ nhất)

- **Làm gì:** cho mỗi câu `cross-lingual` một danh sách anchor thay vì một anchor —
  thêm bản tiếng Việt tương đương (chính là các chunk đang đứng top-1).
- **File sửa:** `data/eval_set.json` (thêm `context_anchors: [...]`, giữ
  `context_anchor` để tương thích), `eval/check_corpus.py` (kiểm tra từng anchor),
  `eval/run_eval.py` (`find_rank` nhận list, trả rank nhỏ nhất).
- **File thêm:** không.
- **Vì sao cải thiện:** số cross-lingual sẽ phản ánh đúng năng lực retrieval; nếu
  top-1 VI đã đúng thì recall nhóm này có thể lên 1.000 mà **không đổi một dòng
  retrieval nào**. Đây là sửa thước đo, không phải sửa hệ thống — phải ghi rõ như
  vậy trong `data/eval_log.md` để sau này không so sánh lẫn.
- **Rủi ro:** nới anchor quá tay thì metric mất giá trị. Mỗi anchor thêm vào phải
  là câu trả lời thật, không phải "có liên quan".

### B. Tăng candidates + chống trùng nguồn

- **Làm gì:** `candidates` 20 → 50 (đủ phủ rank 35 của #6), và thêm tuỳ chọn
  `max_per_source` khi cắt top-k (ví dụ tối đa 2 chunk cùng file) để 5 ghế không bị
  một file chiếm hết.
- **File sửa:** `src/retrieval/engine.py` (tham số + bước cắt), `src/config.py`
  (`hybrid_candidates`, thêm `max_per_source`), `.env.example`,
  `tests/test_engine.py`, `eval/run_eval.py` (ghi cấu hình vào log).
- **File thêm:** không.
- **Vì sao cải thiện:** đáp án đã nằm trong top-20/35, chỉ bị chunk cùng chủ đề
  đẩy xuống. Tăng ngân sách + đa dạng nguồn là can thiệp đúng chỗ, không cần dịch.
- **Rủi ro:** đa dạng nguồn có thể đẩy chunk chứa đáp án chi tiết ra khỏi top-5 ở
  các câu `vn-natural` đang 1.000. Phải đo cả 26 câu, không chỉ nhóm cross-lingual.
  Chi phí: quét 50 thay vì 20 chunk, ở 370 chunk là không đáng kể.

### C. Dịch query trước khi embed (đúng nghĩa cross-lingual)

- **Làm gì:** cắm `QueryTransformer` gọi LLM dịch Việt→Anh; embed bản dịch (hoặc
  embed cả hai rồi RRF).
- **File thêm:** `src/retrieval/adapters/llm_translator.py` (implement
  `QueryTransformer`), `tests/test_llm_translator.py`.
- **File sửa:** `src/retrieval_factory.py` (truyền `transformer=`),
  `src/config.py` + `.env.example` (bật/tắt, model), `eval/run_eval.py` (cờ
  `--translate`).
- **Vì sao có thể cải thiện:** nếu embedding thật sự không khớp nghĩa Việt–Anh thì
  đưa hai bên về cùng ngôn ngữ sẽ thu hẹp khoảng cách.
- **Vì sao **không** ưu tiên:** §3 cho thấy embedding đã xếp đáp án vào top-20.
  Dịch query không sửa được việc chunk VI cùng chủ đề đứng trên.
- **Rủi ro:** thêm một lần gọi LLM mỗi câu hỏi (độ trễ + tiền + phụ thuộc mạng);
  dịch sai làm hỏng cả câu VI; **gửi nội dung người dùng ra provider thứ ba** —
  với dự án có dữ liệu riêng thì đây là quyết định privacy, không chỉ kỹ thuật.

### D. Đổi embedding

- **File sửa:** `src/config.py` (`embedding_model`), `eval/seed_corpus.py` (ingest
  lại), `src/ingestion.py` (kiểm tra chiều vector).
- **Rủi ro:** phải ingest lại 370 chunk; anchor có thể lệch; so sánh với baseline
  cũ không còn công bằng. Chỉ làm khi A–C đều thất bại, vì bge-m3 đang xếp đáp án
  ở rank 3–35 — không có dấu hiệu là nút thắt.

## 6. Rủi ro chung của cả Bước 2

- **Mẫu quá nhỏ:** 6 câu, mỗi câu = 16.7pp của nhóm và 3.85pp toàn bộ. Mọi delta
  nhỏ hơn ~4pp là nhiễu. Muốn kết luận chắc phải mở rộng eval trước.
- **Bẫy 1-file-1-chunk:** cả 6 câu đều trỏ về đúng một chunk PDF. Bất kỳ thay đổi
  nào "tình cờ" đẩy chunk đó lên sẽ +5/6 ngay, nhưng không tổng quát cho corpus
  thật. Phải nói rõ trong báo cáo.
- **Sửa metric để đẹp số:** nếu làm A mà không ghi lý do, người đọc sau sẽ tưởng
  retrieval tiến bộ. Bắt buộc ghi "đổi annotation" vào `data/eval_log.md`.
- **Trộn thay đổi:** mỗi hạng mục A/B/C/D là một commit và một label riêng, nếu
  không sẽ không quy được delta.

## 7. Điều kiện thành công

- `cross-lingual` recall@5 tăng, **và** recall@5 toàn bộ 26 câu không giảm dưới
  **0.808**, **và** `vn-natural` / `lookup` / `short` / `descriptive` không tụt.
- Nếu chỉ A làm số đổi mà retrieval không đổi: ghi rõ "sửa annotation", không nhận
  là cải tiến retrieval.
- Nếu B làm #6 lên nhưng `vn-natural` tụt: quay lại, không giữ.

## 8. Chưa chắc — cần bạn kiểm tra

1. Đọc tay 6 câu #1–#6 và trả lời: top-1 (hoặc top-3) hiện tại có thật sự trả lời
   đúng không? Nếu có ≥4 câu đúng thì kết luận "cross-lingual 0.167" là artefact,
   và A là việc đúng để làm trước.
2. Nhóm này có nên tách thành hai loại: "hỏi bằng tiếng Việt, đáp án ở tài liệu
   tiếng Anh" và "đáp án chỉ có ở tài liệu tiếng Anh"? Hiện đang trộn.
3. Có chấp nhận đánh đổi độ trễ để dịch query không? Nếu không, C bị loại ngay từ
   đầu và chỉ còn A/B.
4. Ngưỡng thành công 0.808 ở trên có đúng ý bạn không, hay ưu tiên tuyệt đối cho
   nhóm cross-lingual kể cả khi nhóm khác giảm?
