# Chẩn đoán biến động Q3 → Q4

- **Mã Skill:** `skill_diagnosis`

## Mục tiêu

Phân rã cộng chênh lệch doanh thu Q3 → Q4 theo 4 chiều, so sánh tỷ lệ trả lại và phân rã đóng góp điểm phần trăm kèm kiểm định z hai tỷ lệ trên 5 chiều, tổng hợp các số liệu headline không suy diễn nhân quả.

## Đầu vào

- Tập dòng enriched.rows từ skill_data_preparation
- Kết quả bối cảnh từ skill_kpi

## Đầu ra

- decomposition (region, channel, category, segment)
- returnRates (5 chiều) và attribution (5 chiều kèm kiểm định z)
- headlineFacts (topGroup 4 chiều phân rã + returnRateChange tổng hợp chỉ bằng số)

## Cách gọi

Gọi qua HTTP POST /api/agent/run hoặc gọi trực tiếp runSkill("skill_diagnosis", ctx) trong lib/agent.ts sau khi chạy skill_data_preparation và skill_kpi.

## Điều kiện kiểm tra

| Mã | Tên | Mức độ | Dừng Agent hay không | Điều kiện |
| --- | --- | --- | --- | --- |
| CP_DECOMPOSITION | Cân bằng phân rã doanh thu từng chiều | blocker | Có (DỪNG) | Với từng chiều trong 4 chiều (region, channel, category, segment), tổng delta các nhóm = tổng chênh lệch; mỗi chiều được đối soát RIÊNG, không cộng hai chiều. |
| CP_ATTRIBUTION | Cân bằng phân rã tỷ lệ trả lại từng chiều | blocker | Có (DỪNG) | Với từng chiều trong 5 chiều (category, region, channel, segment, leadGroup), tổng đóng góp điểm phần trăm = thay đổi tổng. |
| CP_COMPARABLE_Q3_Q4 | Tính khả dụng so sánh Q3 và Q4 | warning | Không (TIẾP TỤC) | Nếu thiếu Q3 hoặc Q4 thì phân tích chẩn đoán báo comparable = false và không đưa kết luận so sánh. |

## Phụ thuộc

- `skill_data_preparation`
- `skill_kpi`

## Module sử dụng

- `lib/decompose.ts`
- `lib/returns.ts`
- `lib/attribution.ts`
- `lib/stats.ts`
