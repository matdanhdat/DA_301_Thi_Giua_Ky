# Khám phá dữ liệu (EDA)

- **Mã Skill:** `skill_eda`

## Mục tiêu

Tính thống kê mô tả doanh thu COMPLETED, phân bố histogram, doanh thu theo tháng 2025, phân nhóm theo ngành hàng/thời gian giao/dải chiết khấu, tương quan Pearson/Spearman, top 5 ngoại lai và 3 giả thuyết mô tả.

## Đầu vào

- Tập dòng đã làm sạch và nối bảng (enriched.rows) từ skill_data_preparation

## Đầu ra

- summary, histogram (9 khoảng), monthlyRevenue (2025-01..2025-12)
- byCategory, leadVsScore, byDiscountBand
- correlation (pairs, pearson, spearman, justification, interpretation)
- outliers (top 5 + outlierPolicy) và hypotheses (H1, H2, H3)

## Cách gọi

Gọi qua HTTP POST /api/agent/run hoặc gọi trực tiếp runSkill("skill_eda", ctx) trong lib/agent.ts sau khi chạy skill_data_preparation.

## Điều kiện kiểm tra

| Mã | Tên | Mức độ | Dừng Agent hay không | Điều kiện |
| --- | --- | --- | --- | --- |
| EDA_HISTOGRAM_SUM | Khớp tổng số lượng các khoảng histogram | blocker | Có (DỪNG) | Tổng count trên 9 khoảng histogram = n (số đơn COMPLETED). |
| EDA_MONTHLY_SUM | Khớp tổng doanh thu 12 tháng năm 2025 | blocker | Có (DỪNG) | Tổng doanh thu 12 tháng 2025-01..2025-12 = tổng doanh thu COMPLETED năm 2025. |
| EDA_CORRELATION_VALID | Tính hợp lệ của phép tính tương quan | warning | Không (TIẾP TỤC) | Có ít nhất 3 cặp hợp lệ (event_score_mean khác null) và phương sai hai biến khác 0. |

## Phụ thuộc

- `skill_data_preparation`

## Module sử dụng

- `lib/eda.ts`
