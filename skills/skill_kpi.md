# Tính KPI

- **Mã Skill:** `skill_kpi`

## Mục tiêu

Tính 5 KPI cốt lõi + tỷ lệ trả lại trên 3 kỳ (Cả năm 2025, Q3, Q4) theo chuỗi tháng row.month, nối chỉ tiêu tại cấp (tháng, chi nhánh) và đính kèm từ điển định nghĩa KPI cố định.

## Đầu vào

- Tập dòng enriched.rows từ skill_data_preparation
- Bảng chỉ tiêu data_de03/targets.csv

## Đầu ra

- kpis cho 3 kỳ: year2025, q3, q4 (revenue, grossProfit, grossMargin, aov, targetAttainment, returnRate, unmatchedRevenue, naReasons)
- definitions (6 định nghĩa KPI chuẩn từ KPI_DEFINITIONS)

## Cách gọi

Gọi qua HTTP POST /api/agent/run hoặc gọi trực tiếp runSkill("skill_kpi", ctx) trong lib/agent.ts sau khi chạy skill_data_preparation.

## Điều kiện kiểm tra

| Mã | Tên | Mức độ | Dừng Agent hay không | Điều kiện |
| --- | --- | --- | --- | --- |
| KPI_TARGET_JOIN | Báo cáo khớp khóa chỉ tiêu | info | Không (TIẾP TỤC) | Báo số khóa (tháng, chi nhánh) khớp chỉ tiêu (targetKeysMatched) và doanh thu không khớp (unmatchedRevenue). |
| KPI_NA_EXPLAINED | Giải thích đầy đủ chỉ số null (NA) | warning | Không (TIẾP TỤC) | Mọi chỉ số KPI trả null do mẫu số bằng 0 đều phải có giải thích tương ứng trong naReasons. |

## Phụ thuộc

- `skill_data_preparation`

## Module sử dụng

- `lib/kpi.ts`
- `lib/targets.ts`
