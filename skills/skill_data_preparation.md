# Chuẩn bị và kiểm toán dữ liệu

- **Mã Skill:** `skill_data_preparation`

## Mục tiêu

Kiểm tra cấu trúc CSV đầu vào (Gate 1), chuẩn hóa, tách clean/quarantine/duplicates, nối bảng danh mục/sự kiện và đánh giá ngưỡng sử dụng được (Gate 2).

## Đầu vào

- Nguồn builtin (data_de03/source_A.csv, source_B.csv) hoặc 1–3 tệp CSV tải lên
- Bảng danh mục units.csv, items.csv, parties.csv và sự kiện events.csv trong data_de03

## Đầu ra

- inputSummary (tên tệp, dung lượng byte, số dòng)
- reconciliation, byFile, quarantineByReason, before.normalization
- gate2 (ok, blockers, warnings, metrics)
- enrichChecks (4 chốt toàn vẹn) và dimensionSource

## Cách gọi

Gọi qua HTTP POST /api/agent/run (toàn chuỗi Agent) hoặc gọi trực tiếp runSkill("skill_data_preparation", ctx) trong lib/agent.ts.

## Điều kiện kiểm tra

| Mã | Tên | Mức độ | Dừng Agent hay không | Điều kiện |
| --- | --- | --- | --- | --- |
| CP_GATE1 | Kiểm tra cấu trúc tệp đầu vào (Gate 1) | blocker | Có (DỪNG) | Mọi tệp phải qua kiểm tra cấu trúc: không rỗng, đủ 12 cột bắt buộc sau ánh xạ, cột số không toàn chữ. |
| CP_RECONCILIATION | Cân bằng đối soát sau làm sạch | blocker | Có (DỪNG) | Số dòng thô = sạch + cách ly + bản dư. |
| CP_GATE2 | Ngưỡng dữ liệu dùng được (Gate 2 blocker) | blocker | Có (DỪNG) | Dữ liệu sạch ít nhất 100 dòng, đạt ít nhất 20% số dòng thô, và có ít nhất 1 giao dịch COMPLETED. |
| CP_GATE2_SOFT | Cảnh báo mẫu thấp hoặc thiếu dữ liệu Q3/Q4 | warning | Không (TIẾP TỤC) | Tỷ lệ sạch dưới 80% hoặc số dòng sạch Q3 hoặc Q4 dưới 100 dòng. |
| CP_JOIN_INTEGRITY | Toàn vẹn nối bảng và tính tiền (Enrich) | blocker | Có (DỪNG) | Cả 4 chốt checks của enrich đều true: record_id duy nhất, không nhân dòng, khớp sự kiện, doanh thu đối soát. |

## Phụ thuộc

- Không có (Skill khởi đầu chuỗi).

## Module sử dụng

- `lib/gate1.ts`
- `lib/prepare.ts`
- `lib/enrich.ts`
- `lib/quality.ts`
- `lib/gate2.ts`
