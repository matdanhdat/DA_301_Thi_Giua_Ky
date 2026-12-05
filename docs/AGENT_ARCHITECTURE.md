# Kiến trúc Agent phân tích dữ liệu (DE_03)

Tài liệu này được sinh tự động hoàn toàn từ nguồn duy nhất `lib/skills/definitions.ts` bằng lệnh `npm run docs:skills`.

## Mục đích

Hợp nhất các module xử lý dữ liệu, kiểm toán chất lượng, EDA, KPI và chẩn đoán biến động Q3 → Q4 thành một Agent duy nhất chạy tuần tự 4 Skill với các chốt kiểm tra dừng/tiếp tục minh bạch, hỗ trợ cả dữ liệu có sẵn (`builtin`) và dữ liệu tải lên (`upload`).

## Sơ đồ kiến trúc từ nhận dữ liệu đến báo cáo

```mermaid
flowchart TD
  A["Nguồn dữ liệu (builtin / upload CSV)"] --> B["Gate 1: Kiểm tra cấu trúc CSV (CP_GATE1)"]
  B -- "Đạt" --> C["Chuẩn bị dữ liệu: prepare + enrich (skill_data_preparation)"]
  B -- "Lỗi cấu trúc" --> H["DỪNG: Con người kiểm tra"]
  C --> D["Đối soát & Toàn vẹn nối bảng (CP_RECONCILIATION, CP_JOIN_INTEGRITY)"]
  D -- "Lệch / Lỗi" --> H
  D -- "Khớp" --> E["Gate 2: Ngưỡng dữ liệu dùng được (CP_GATE2 / CP_GATE2_SOFT)"]
  E -- "Chặn (blocker)" --> H
  E -- "Đạt / Cảnh báo mềm" --> F["EDA: Thống kê mô tả & tương quan (skill_eda)"]
  F -- "Lỗi chốt EDA" --> H
  F -- "Đạt" --> G["KPI: 5 KPI chuẩn + tỷ lệ trả lại (skill_kpi)"]
  G --> I["Chẩn đoán Q3 -> Q4: Phân rã & kiểm định (skill_diagnosis)"]
  I -- "Lệch phân rã / attribution" --> H
  I -- "Khớp" --> J["Kết quả AgentRunResult (JSON)"]
```

## Bảng đầu vào và đầu ra theo từng Skill

| Mã Skill | Tên Skill | Đầu vào | Đầu ra |
| --- | --- | --- | --- |
| `skill_data_preparation` | Chuẩn bị và kiểm toán dữ liệu | Nguồn builtin (data_de03/source_A.csv, source_B.csv) hoặc 1–3 tệp CSV tải lên; Bảng danh mục units.csv, items.csv, parties.csv và sự kiện events.csv trong data_de03 | inputSummary (tên tệp, dung lượng byte, số dòng); reconciliation, byFile, quarantineByReason, before.normalization; gate2 (ok, blockers, warnings, metrics); enrichChecks (4 chốt toàn vẹn) và dimensionSource |
| `skill_eda` | Khám phá dữ liệu (EDA) | Tập dòng đã làm sạch và nối bảng (enriched.rows) từ skill_data_preparation | summary, histogram (9 khoảng), monthlyRevenue (2025-01..2025-12); byCategory, leadVsScore, byDiscountBand; correlation (pairs, pearson, spearman, justification, interpretation); outliers (top 5 + outlierPolicy) và hypotheses (H1, H2, H3) |
| `skill_kpi` | Tính KPI | Tập dòng enriched.rows từ skill_data_preparation; Bảng chỉ tiêu data_de03/targets.csv | kpis cho 3 kỳ: year2025, q3, q4 (revenue, grossProfit, grossMargin, aov, targetAttainment, returnRate, unmatchedRevenue, naReasons); definitions (6 định nghĩa KPI chuẩn từ KPI_DEFINITIONS) |
| `skill_diagnosis` | Chẩn đoán biến động Q3 → Q4 | Tập dòng enriched.rows từ skill_data_preparation; Kết quả bối cảnh từ skill_kpi | decomposition (region, channel, category, segment); returnRates (5 chiều) và attribution (5 chiều kèm kiểm định z); headlineFacts (topGroup 4 chiều phân rã + returnRateChange tổng hợp chỉ bằng số) |

## Bảng công cụ (Module sử dụng)

| Module (`lib/`) | Thuộc Skill | Vai trò |
| --- | --- | --- |
| `lib/gate1.ts` | `skill_data_preparation` | Chuẩn bị và kiểm toán dữ liệu |
| `lib/prepare.ts` | `skill_data_preparation` | Chuẩn bị và kiểm toán dữ liệu |
| `lib/enrich.ts` | `skill_data_preparation` | Chuẩn bị và kiểm toán dữ liệu |
| `lib/quality.ts` | `skill_data_preparation` | Chuẩn bị và kiểm toán dữ liệu |
| `lib/gate2.ts` | `skill_data_preparation` | Chuẩn bị và kiểm toán dữ liệu |
| `lib/eda.ts` | `skill_eda` | Khám phá dữ liệu (EDA) |
| `lib/kpi.ts` | `skill_kpi` | Tính KPI |
| `lib/targets.ts` | `skill_kpi` | Tính KPI |
| `lib/decompose.ts` | `skill_diagnosis` | Chẩn đoán biến động Q3 → Q4 |
| `lib/returns.ts` | `skill_diagnosis` | Chẩn đoán biến động Q3 → Q4 |
| `lib/attribution.ts` | `skill_diagnosis` | Chẩn đoán biến động Q3 → Q4 |
| `lib/stats.ts` | `skill_diagnosis` | Chẩn đoán biến động Q3 → Q4 |

## Bảng chốt kiểm tra

| Mã chốt | Skill | Tên chốt | Mức độ | Dừng Agent | Điều kiện |
| --- | --- | --- | --- | --- | --- |
| `CP_GATE1` | `skill_data_preparation` | Kiểm tra cấu trúc tệp đầu vào (Gate 1) | blocker | Có (DỪNG) | Mọi tệp phải qua kiểm tra cấu trúc: không rỗng, đủ 12 cột bắt buộc sau ánh xạ, cột số không toàn chữ. |
| `CP_RECONCILIATION` | `skill_data_preparation` | Cân bằng đối soát sau làm sạch | blocker | Có (DỪNG) | Số dòng thô = sạch + cách ly + bản dư. |
| `CP_GATE2` | `skill_data_preparation` | Ngưỡng dữ liệu dùng được (Gate 2 blocker) | blocker | Có (DỪNG) | Dữ liệu sạch ít nhất 100 dòng, đạt ít nhất 20% số dòng thô, và có ít nhất 1 giao dịch COMPLETED. |
| `CP_GATE2_SOFT` | `skill_data_preparation` | Cảnh báo mẫu thấp hoặc thiếu dữ liệu Q3/Q4 | warning | Không (TIẾP TỤC) | Tỷ lệ sạch dưới 80% hoặc số dòng sạch Q3 hoặc Q4 dưới 100 dòng. |
| `CP_JOIN_INTEGRITY` | `skill_data_preparation` | Toàn vẹn nối bảng và tính tiền (Enrich) | blocker | Có (DỪNG) | Cả 4 chốt checks của enrich đều true: record_id duy nhất, không nhân dòng, khớp sự kiện, doanh thu đối soát. |
| `EDA_HISTOGRAM_SUM` | `skill_eda` | Khớp tổng số lượng các khoảng histogram | blocker | Có (DỪNG) | Tổng count trên 9 khoảng histogram = n (số đơn COMPLETED). |
| `EDA_MONTHLY_SUM` | `skill_eda` | Khớp tổng doanh thu 12 tháng năm 2025 | blocker | Có (DỪNG) | Tổng doanh thu 12 tháng 2025-01..2025-12 = tổng doanh thu COMPLETED năm 2025. |
| `EDA_CORRELATION_VALID` | `skill_eda` | Tính hợp lệ của phép tính tương quan | warning | Không (TIẾP TỤC) | Có ít nhất 3 cặp hợp lệ (event_score_mean khác null) và phương sai hai biến khác 0. |
| `KPI_TARGET_JOIN` | `skill_kpi` | Báo cáo khớp khóa chỉ tiêu | info | Không (TIẾP TỤC) | Báo số khóa (tháng, chi nhánh) khớp chỉ tiêu (targetKeysMatched) và doanh thu không khớp (unmatchedRevenue). |
| `KPI_NA_EXPLAINED` | `skill_kpi` | Giải thích đầy đủ chỉ số null (NA) | warning | Không (TIẾP TỤC) | Mọi chỉ số KPI trả null do mẫu số bằng 0 đều phải có giải thích tương ứng trong naReasons. |
| `CP_DECOMPOSITION` | `skill_diagnosis` | Cân bằng phân rã doanh thu từng chiều | blocker | Có (DỪNG) | Với từng chiều trong 4 chiều (region, channel, category, segment), tổng delta các nhóm = tổng chênh lệch; mỗi chiều được đối soát RIÊNG, không cộng hai chiều. |
| `CP_ATTRIBUTION` | `skill_diagnosis` | Cân bằng phân rã tỷ lệ trả lại từng chiều | blocker | Có (DỪNG) | Với từng chiều trong 5 chiều (category, region, channel, segment, leadGroup), tổng đóng góp điểm phần trăm = thay đổi tổng. |
| `CP_COMPARABLE_Q3_Q4` | `skill_diagnosis` | Tính khả dụng so sánh Q3 và Q4 | warning | Không (TIẾP TỤC) | Nếu thiếu Q3 hoặc Q4 thì phân tích chẩn đoán báo comparable = false và không đưa kết luận so sánh. |

## Từ điển KPI chuẩn (6 chỉ số cố định)

| Mã KPI | Tên | Công thức | Đơn vị | Xử lý mẫu số bằng 0 |
| --- | --- | --- | --- | --- |
| `revenue` | Tổng doanh thu ghi nhận | SUM(r), với r = ROUND_HALF_UP(quantity × unit_price × (1 − discount_rate)) trên giao dịch COMPLETED, ngược lại r = 0 | VNĐ | không có mẫu số |
| `grossProfit` | Tổng lợi nhuận gộp | SUM(g), g = r − c, c = quantity × unit_cost trên giao dịch COMPLETED, ngược lại c = 0 | VNĐ | không có mẫu số |
| `grossMargin` | Biên lợi nhuận gộp | SUM(g) / SUM(r) | tỷ lệ (hiển thị %) | tổng doanh thu bằng 0 thì trả null (NA) kèm lý do; không lấy trung bình các biên |
| `aov` | Giá trị giao dịch hoàn tất bình quân | SUM(r) / COUNT(COMPLETED) | VNĐ mỗi giao dịch | không có giao dịch COMPLETED thì trả null (NA) kèm lý do |
| `targetAttainment` | Tỷ lệ hoàn thành chỉ tiêu | SUM(r) / SUM(revenue_target) tại cấp (tháng, chi nhánh) | tỷ lệ (hiển thị %) | tổng chỉ tiêu bằng 0 thì trả null (NA); khóa không có chỉ tiêu không bị tự điền 0, doanh thu của khóa đó báo riêng ở unmatchedRevenue |
| `returnRate` | Tỷ lệ trả lại | RETURNED / (COMPLETED + RETURNED) | tỷ lệ theo SỐ giao dịch (không phải giá trị) | mẫu số bằng 0 thì trả null (NA) kèm lý do |

## Khi nào Agent tiếp tục, khi nào dừng

- **[STOP] `CP_GATE1` (blocker):** DỪNG Agent ngay tại "Chuẩn bị và kiểm toán dữ liệu" để người kiểm tra xử lý khi không đạt chốt "Kiểm tra cấu trúc tệp đầu vào (Gate 1)" (CP_GATE1): Mọi tệp phải qua kiểm tra cấu trúc: không rỗng, đủ 12 cột bắt buộc sau ánh xạ, cột số không toàn chữ.
- **[STOP] `CP_RECONCILIATION` (blocker):** DỪNG Agent ngay tại "Chuẩn bị và kiểm toán dữ liệu" để người kiểm tra xử lý khi không đạt chốt "Cân bằng đối soát sau làm sạch" (CP_RECONCILIATION): Số dòng thô = sạch + cách ly + bản dư.
- **[STOP] `CP_GATE2` (blocker):** DỪNG Agent ngay tại "Chuẩn bị và kiểm toán dữ liệu" để người kiểm tra xử lý khi không đạt chốt "Ngưỡng dữ liệu dùng được (Gate 2 blocker)" (CP_GATE2): Dữ liệu sạch ít nhất 100 dòng, đạt ít nhất 20% số dòng thô, và có ít nhất 1 giao dịch COMPLETED.
- **[CONTINUE] `CP_GATE2_SOFT` (warning):** TIẾP TỤC chạy Agent (ghi cảnh báo) tại "Chuẩn bị và kiểm toán dữ liệu" liên quan chốt "Cảnh báo mẫu thấp hoặc thiếu dữ liệu Q3/Q4" (CP_GATE2_SOFT): Tỷ lệ sạch dưới 80% hoặc số dòng sạch Q3 hoặc Q4 dưới 100 dòng.
- **[STOP] `CP_JOIN_INTEGRITY` (blocker):** DỪNG Agent ngay tại "Chuẩn bị và kiểm toán dữ liệu" để người kiểm tra xử lý khi không đạt chốt "Toàn vẹn nối bảng và tính tiền (Enrich)" (CP_JOIN_INTEGRITY): Cả 4 chốt checks của enrich đều true: record_id duy nhất, không nhân dòng, khớp sự kiện, doanh thu đối soát.
- **[STOP] `EDA_HISTOGRAM_SUM` (blocker):** DỪNG Agent ngay tại "Khám phá dữ liệu (EDA)" để người kiểm tra xử lý khi không đạt chốt "Khớp tổng số lượng các khoảng histogram" (EDA_HISTOGRAM_SUM): Tổng count trên 9 khoảng histogram = n (số đơn COMPLETED).
- **[STOP] `EDA_MONTHLY_SUM` (blocker):** DỪNG Agent ngay tại "Khám phá dữ liệu (EDA)" để người kiểm tra xử lý khi không đạt chốt "Khớp tổng doanh thu 12 tháng năm 2025" (EDA_MONTHLY_SUM): Tổng doanh thu 12 tháng 2025-01..2025-12 = tổng doanh thu COMPLETED năm 2025.
- **[CONTINUE] `EDA_CORRELATION_VALID` (warning):** TIẾP TỤC chạy Agent (ghi cảnh báo) tại "Khám phá dữ liệu (EDA)" liên quan chốt "Tính hợp lệ của phép tính tương quan" (EDA_CORRELATION_VALID): Có ít nhất 3 cặp hợp lệ (event_score_mean khác null) và phương sai hai biến khác 0.
- **[CONTINUE] `KPI_TARGET_JOIN` (info):** TIẾP TỤC chạy Agent (ghi thông tin) tại "Tính KPI" liên quan chốt "Báo cáo khớp khóa chỉ tiêu" (KPI_TARGET_JOIN): Báo số khóa (tháng, chi nhánh) khớp chỉ tiêu (targetKeysMatched) và doanh thu không khớp (unmatchedRevenue).
- **[CONTINUE] `KPI_NA_EXPLAINED` (warning):** TIẾP TỤC chạy Agent (ghi cảnh báo) tại "Tính KPI" liên quan chốt "Giải thích đầy đủ chỉ số null (NA)" (KPI_NA_EXPLAINED): Mọi chỉ số KPI trả null do mẫu số bằng 0 đều phải có giải thích tương ứng trong naReasons.
- **[STOP] `CP_DECOMPOSITION` (blocker):** DỪNG Agent ngay tại "Chẩn đoán biến động Q3 → Q4" để người kiểm tra xử lý khi không đạt chốt "Cân bằng phân rã doanh thu từng chiều" (CP_DECOMPOSITION): Với từng chiều trong 4 chiều (region, channel, category, segment), tổng delta các nhóm = tổng chênh lệch; mỗi chiều được đối soát RIÊNG, không cộng hai chiều.
- **[STOP] `CP_ATTRIBUTION` (blocker):** DỪNG Agent ngay tại "Chẩn đoán biến động Q3 → Q4" để người kiểm tra xử lý khi không đạt chốt "Cân bằng phân rã tỷ lệ trả lại từng chiều" (CP_ATTRIBUTION): Với từng chiều trong 5 chiều (category, region, channel, segment, leadGroup), tổng đóng góp điểm phần trăm = thay đổi tổng.
- **[CONTINUE] `CP_COMPARABLE_Q3_Q4` (warning):** TIẾP TỤC chạy Agent (ghi cảnh báo) tại "Chẩn đoán biến động Q3 → Q4" liên quan chốt "Tính khả dụng so sánh Q3 và Q4" (CP_COMPARABLE_Q3_Q4): Nếu thiếu Q3 hoặc Q4 thì phân tích chẩn đoán báo comparable = false và không đưa kết luận so sánh.

## Cách tích hợp thành một Agent

- Hàm `runAgent(input)` trong `lib/agent.ts` khởi tạo ngữ cảnh dùng chung `AgentContext` và gọi tuần tự 4 Skill qua `runSkill(skillId, ctx)` theo đúng thứ tự: `skill_data_preparation` → `skill_eda` → `skill_kpi` → `skill_diagnosis`.
- Khi bất kỳ chốt `blocker` nào không đạt hoặc phát sinh ngoại lệ nghiệp vụ bên trong Skill, bước hiện tại chuyển trạng thái `stopped` (ghi `stoppedAt`), các bước phía sau chuyển thành `skipped`, và kết quả tổng trả `status: "stopped"`, `stateUnchanged: true`.
- Các cảnh báo `warning` (như `CLEAN_RATIO_LOW`, `INSUFFICIENT_Q3_Q4`, `EDA_CORRELATION_UNAVAILABLE`) hoặc `info` không dừng Agent: Agent ghi nhận vào `warnings` và trả `status: "completed_with_warnings"` (hoặc `"completed"` nếu không có cảnh báo).
- Điểm gọi HTTP thống nhất cho client/hệ thống ngoài là `POST /api/agent/run` (nhận `source: "builtin"` hoặc `source: "upload"`, trả `200` hoặc `422` với `AgentRunResult`, không trả `500` cho lỗi nghiệp vụ).

## Giới hạn

- **Chế độ tải lên (`upload`):** Các bảng danh mục (`units.csv`, `items.csv`, `parties.csv`), bảng chỉ tiêu (`targets.csv`) và nhật ký sự kiện (`events.csv`) luôn lấy cố định từ thư mục `data_de03` (`dimensionSource = "data_de03"`).
- **Giới hạn kích thước:** Tổng dung lượng văn bản tải lên tối đa 4.200.000 byte; ngoài ra thân yêu cầu JSON không được vượt 4.500.000 byte do giới hạn nền tảng (tệp có xuống dòng CRLF làm thân JSON lớn hơn khoảng 2 byte mỗi dòng; giao diện sẽ kiểm tra dung lượng trước khi gửi).
- **Tên tệp và tiêu đề cột tải lên:** Chỉ nhận 1–3 tệp `.csv` khớp `/^[A-Za-z0-9._-]{1,80}\.csv$/i`, không trùng tên; tệp tải lên phải có tên và tiêu đề cột như `source_A.csv` hoặc `source_B.csv`, riêng tiêu đề tiền tố `src_` chỉ nhận khi tên tệp là `source_B.csv`.

## Phân công thành viên

| Thành viên | Phần việc | Sản phẩm bàn giao | Phép kiểm tra tự giải thích khi demo |
| --- | --- | --- | --- |
| (điền tên) | Skill chuẩn bị dữ liệu (gate1, prepare, quality, export) | `lib/gate1.ts`, `lib/prepare.ts`, `lib/quality.ts`, `lib/gate2.ts`, `lib/export.ts`, `app/api/agent/export/route.ts` | Chạy `npm run test:gate1`, `test:prepare`, `test:quality`, `test:export` chứng minh 48480 = 45120 + 2880 + 480 và xuất chia phần < 4MB |
| (điền tên) | Skill EDA | `lib/eda.ts`, `app/api/eda/route.ts`, `tests/eda.test.ts` | Chạy `npm run test:eda` chứng minh summary 39880 đơn COMPLETED, histogram khớp tổng n và top 5 ngoại lai được giữ |
| (điền tên) | Skill KPI và chỉ tiêu | `lib/kpi.ts`, `lib/targets.ts`, `verify/independent_kpi.ts`, `tests/independent.test.ts` | Chạy `npm run test:independent` chứng minh đối chiếu độc lập 5 KPI + `mismatchRows = 0` trên 45120 dòng |
| (điền tên) | Skill chẩn đoán (phân rã, tỷ lệ trả lại, kiểm định) | `lib/decompose.ts`, `lib/returns.ts`, `lib/attribution.ts`, `lib/stats.ts`, `tests/attribution.test.ts` | Chạy `npm run test:analysis`, `test:stats`, `test:attribution` chứng minh phân rã cộng khớp tổng delta doanh thu và đóng góp điểm phần trăm |
| (điền tên) | Agent điều phối, replay, kiểm thử và triển khai | `lib/pipeline_input.ts`, `lib/skills/definitions.ts`, `lib/agent.ts`, `lib/replay.ts`, `app/api/agent/*`, `scripts/*`, `tests/skills.test.ts`, `tests/agent.test.ts` | Chạy `npm run test:replay`, `test:skills`, `test:agent`, `npm run evidence` và `npm run build` chứng minh chuỗi 4 Skill, chế độ upload và tính bất biến khi replay |

Thay '(điền tên)' bằng tên thành viên thực tế.
