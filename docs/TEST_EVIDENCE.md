# Hồ sơ bằng chứng kiểm thử (TEST EVIDENCE)

- Thời điểm chạy (UTC): `2026-12-05T00:55:42.736Z`
- Node: `v20.18.0`
- Commit nền (HEAD trước khi commit hồ sơ này): `d068378`

| Mã test | Tên | Đầu vào | Kết quả kỳ vọng | Kết quả thực tế | Kết luận |
| --- | --- | --- | --- | --- | --- |
| T1 | Chuẩn hóa | source_A.csv, source_B.csv + CSV 1 dòng unit_price="53,700" | source_B dateNotIso=480, codeNotUppercase.status=480; source_A numericWithComma.unit_price=480, codeWhitespace.branch_id=480, codeNotUppercase.branch_id=480; các mục khác=0; mẫu "53,700" -> "53700" | source_B: dateNotIso=480, statusCase=480, extras={}; source_A: dateNotIso=0, commaPrice=480, wsBranch=480, caseBranch=480, extras={}; mẫu="53,700"->"53700" | PASS |
| T2 | Bản lặp | source_A.csv + source_B.csv + CSV tự tạo 2 dòng trùng record_id khác quantity | duplicates=480 toàn bộ thuộc source_B.csv trỏ về source_B.csv; tự tạo cùng ID khác nội dung: clean=0, quarantine=2 | duplicates=480, allSourceB=true; tự tạo khác nội dung: clean=0, quarantine=2 | PASS |
| T3 | Cách ly | source_A.csv + source_B.csv | quarantine=2880 (6 lý do x 480: A=[FK_product_id, NOT_NUMERIC_unit_price, BAD_discount_rate], B=[BAD_quantity, BAD_DATE, MISSING_branch_id]); đối soát 48480=45120+2880+480 | quarantine=2880, A={"FK_product_id":480,"NOT_NUMERIC_unit_price":480,"BAD_discount_rate":480}, B={"BAD_quantity":480,"BAD_DATE":480,"MISSING_branch_id":480}; raw=48480=45120+2880+480 (balanced=true) | PASS |
| T4 | Ngoại lai hợp lệ được giữ | tập clean đã enrich (COMPLETED) | nAboveUpperFence=1322 còn trong clean; D03-003647 revenue=79744500 có mặt trong clean; COMPLETED=39880 | nAboveUpperFence=1322, D03-003647.revenue=79744500, COMPLETED=39880 | PASS |
| T5 | Nối bảng | prep.clean + units/items/parties + events.csv | clean trước=sau=45120; 4 checks=true; totalRevenue=32418510810; events total=72172, matched=67818, orphan=4354; rowsWithoutEvents=11233 đều có event_score_mean=null | trước=45120, sau=45120, checks={"uniqueRecordIds":true,"fanOutFree":true,"eventJoinConsistent":true,"revenueReconciled":true}, rev=32418510810, events={"totalEventRows":72172,"matchedEventRows":67818,"orphanEventRows":4354}, rowsWithoutEvents=11233, allNull=true | PASS |
| T6 | KPI độc lập | 4 phần clean.csv từ GET /api/export + data_de03/targets.csv + POST /api/analysis | mismatchRows=0 trên 45120 dòng; rev2025=32418510810, gp=9134611616, margin=0.281771475, aov=812901.474674, returnRate=0.052484022, targetUsed=33787646373, attainment=0.959478220, Q4-Q3=-1202124009; khớp /api/analysis | mismatchRows=0/45120, rev2025=32418510810, gp=9134611616, margin=0.2817714752394575, aov=812901.474674022, retRate=0.05248402195347953, attainment=0.9594782202972834, Q3=8489471127, Q4=7287347118, delta=-1202124009 | PASS |
| T7 | Nạp lại (replay) | baseState + replay_batch.csv (run1, run2, secondLoad) | baseSha256=b953594fb6073ca97be165be56d6ce4d4d904592c6bda5207d599ac00cd663cd (không đổi); run1=run2 Sha256=a8cb490ee930e91b2dab6cb842b041e59c0a0474ebe17b2b40a4af76d45c34ce; secondLoad thêm 0 khóa | baseBefore=b953594fb6073ca97be165be56d6ce4d4d904592c6bda5207d599ac00cd663cd, baseAfter=b953594fb6073ca97be165be56d6ce4d4d904592c6bda5207d599ac00cd663cd, run1=a8cb490ee930e91b2dab6cb842b041e59c0a0474ebe17b2b40a4af76d45c34ce, run2=a8cb490ee930e91b2dab6cb842b041e59c0a0474ebe17b2b40a4af76d45c34ce, secondLoadAdded=0 | PASS |
| T8 | Thiếu cột | replay thiếu unit_price; bản source_A.csv cắt bỏ cột quantity trong bộ nhớ | replay trả ok=false GATE1_FAILED, base giữ nguyên hash và revenue=32418510810; source_A cắt quantity fail MISSING_COLUMNS | replay: ok=false, code=GATE1_FAILED, baseRev=32418510810; source_A cắt quantity: ok=false, errors=["MISSING_COLUMNS: Thiếu các cột bắt buộc sau ánh xạ: quantity."] | PASS |
| T9 | Lỗi đã sửa 1 (".5" & "+3", module 03B) | TRƯỚC: revenueRounded("+3","1000",".5"); SAU: CSV qua prepare+enrich với +3, "1,000", .5, unit_cost=400 | TRƯỚC ném INVALID_DECIMAL; SAU revenue=1500, cost=1200, grossProfit=300 | TRƯỚC: INVALID_DECIMAL: Chuỗi số không đúng định dạng "-?\d+(\.\d+)?": "+3"; SAU: rev=1500, cost=1200, gp=300 | PASS |
| T10 | Chống hồi quy: so sánh số theo giá trị trong replay | Các cặp số đưa vào decimalsEqualExact của lib/replay.ts hiện hành: ("1000","100.0"), ("30","30.0"), ("5","0.5"), ("0.1","0.10"), ("+5","5") | ("1000","100.0") = false; ("30","30.0") = true; ("5","0.5") = false; ("0.1","0.10") = true; ("+5","5") = true | ("1000","100.0")=false, ("30","30.0")=true, ("5","0.5")=false, ("0.1","0.10")=true, ("+5","5")=true | PASS |
| T11 | Thời gian hai lần chạy cùng dữ liệu | stageDurationsMs của run1 và run2 từ runReplayScenario | Ghi nhận thời gian (ms) thực tế và nhận xét chênh lệch dưới 50% | run1=184.76 ms, run2=172.05 ms — Chênh lệch 6.88% (< 50%), thời gian hai lần chạy ổn định. | PASS |

Đối chứng minh họa: một công thức sai thường gặp (dùng chung hệ số căn chỉnh của số thứ nhất cho cả hai số) cho kết quả true với cặp (1000, 100.0). Hàm minh họa illustrativeWrongEqual được viết trong scripts/evidence.ts chỉ để minh họa, KHÔNG phải mã từng chạy ở bất kỳ bản nào của hệ thống. (Kết quả chạy thật: illustrativeWrongEqual("1000", "100.0") = true.)

## Lỗi đã sửa: trước và sau

1. **Module 03B — Chuỗi số `".5"` và `"+3"` (T9):**
   - **Trước bản vá:** Mô phỏng bằng cách gọi hàm `revenueRounded("+3", "1000", ".5")` trực tiếp trên chuỗi chưa chuẩn hóa (đúng đường dữ liệu mà `enrich` ở tag `v03` đã dùng: `prepare` giữ nguyên `"+3"` và `".5"`, còn `enrich` ở `v03` truyền thẳng `row.quantity, row.unit_price, row.discount_rate` vào `revenueRounded` không qua bước chuẩn hóa chuỗi số nào) -> ném ngoại lệ `INVALID_DECIMAL: Chuỗi số không đúng định dạng "-?\d+(\.\d+)?": "+3"`.
   - **Sau bản vá:** Sau khi chuẩn hóa qua `prepare()` + `canonicalDecimal()` ở `lib/enrich.ts` (với `quantity="+3"`, `unit_price="1,000"`, `unit_cost="400"`, `discount_rate=".5"`), kết quả thu được `revenue=1500`, `cost=1200`, `grossProfit=300`.

## Ghi chú trung thực

Module 09 không sửa lỗi nào trong lib/replay.ts: hàm decimalsEqualExact đã đúng từ module 08; module 09 chỉ thêm từ khóa export cho hàm này và bộ test chống hồi quy tests/replay_guard.test.ts.
