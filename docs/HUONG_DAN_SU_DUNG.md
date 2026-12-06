# Hướng dẫn sử dụng — Đồng Xanh Analytics

Hệ thống **Đồng Xanh Analytics** kiểm toán cấu trúc CSV, làm sạch dữ liệu, khám phá phân bố (EDA), tính KPI, chẩn đoán biến động Q3 → Q4 và xuất báo cáo HTML/CSV theo chuỗi 4 Skill có chốt kiểm tra minh bạch. *(Dữ liệu mặc định là dữ liệu giả lập phục vụ kiểm thử/thi.)*

---

## 1. Quy trình sử dụng từng bước

1. **Tab Tổng quan**: Đọc mô tả quy trình 5 bước và bấm **Bắt đầu** để chuyển sang tab **Dữ liệu**.
2. **Tab Dữ liệu — Chọn nguồn & chạy Agent**:
   - **Dữ liệu có sẵn De_03**: Dùng ngay bộ dữ liệu chuẩn có sẵn trên hệ thống.
   - **Tải lên 1–3 file .csv**: Chọn hoặc kéo thả từ `1` đến `3` tệp CSV giao dịch (dạng `source_A.csv` / `source_B.csv`; các bảng danh mục, chỉ tiêu, sự kiện luôn lấy từ bộ có sẵn).
   - Bấm **Chạy Agent** (chỉ bấm 1 lần). Hệ thống chạy tuần tự Bước 1/2 (`/api/agent/run`) rồi Bước 2/2 (`/api/insights`). Khi trạng thái chuyển sang **Hoàn tất**, mở các tab kết quả. Muốn chạy lại trên cùng dữ liệu, bấm **Chạy lại**; muốn xóa phiên hiện tại, bấm **Xóa kết quả**.
3. **Xem kết quả phân tích**:
   - **Tab Chất lượng**: Kiểm tra đối soát `Tổng dòng thô = Dòng sạch + Dòng cách ly + Bản trùng`, kết quả Gate 1, Gate 2, bảng lý do cách ly và thống kê chuẩn hóa trước làm sạch.
   - **Tab EDA**: Xem thống kê mô tả giao dịch `COMPLETED`, biểu đồ Histogram doanh thu, tương quan `lead_days` với điểm sự kiện, doanh thu 12 tháng và 3 giả thuyết mô tả.
   - **Tab KPI & Chẩn đoán**: Xem bảng KPI (Q3, Q4, Cả năm 2025), phân rã doanh thu theo 4 chiều, phân rã tỷ lệ trả lại & kiểm định z theo 5 chiều, và các insight/đề xuất hành động. Công tắc **Dùng AI viết lại lời văn** mặc định **TẮT** (dùng bản theo luật `rule-based`); khi bật, mọi số liệu KPI vẫn giữ nguyên bản gốc và tự động lùi về `rule-based` nếu AI không khả dụng.

---

## 2. Giới hạn tải lên (Upload)

Theo cấu hình kiểm tra đầu vào tại `lib/ui/limits.ts`:

- **Số lượng tệp**: từ **1** đến tối đa **3 tệp** `.csv` mỗi lần chạy (`MAX_UPLOAD_FILES = 3`).
- **Quy tắc tên tệp**: chỉ gồm chữ cái không dấu `A–Z`, `a–z`, chữ số `0–9`, dấu chấm `.`, gạch dưới `_`, gạch ngang `-`, dài tối đa **80 ký tự** trước phần mở rộng `.csv` (`UPLOAD_FILENAME_REGEX = /^[A-Za-z0-9._-]{1,80}\.csv$/i`). Không dùng khoảng trắng, dấu tiếng Việt hoặc ký tự đặc biệt; không chọn trùng tên tệp; không chọn tệp rỗng.
- **Tổng dung lượng nội dung văn bản**: tối đa **4.200.000 byte** (~`4,01 MB`, `MAX_UPLOAD_BYTES = 4_200_000`).
- **Kích thước gói dữ liệu JSON gửi API**: phải nhỏ hơn **4.500.000 byte** (~`4,29 MB`, `MAX_JSON_BODY_BYTES = 4_500_000`).

---

## 3. Cách tải 3 tệp CSV và Báo cáo HTML

Tại **Tab Agent & Báo cáo**:

- **Xuất 3 tệp CSV** (`Tải CSV 1: clean.csv`, `Tải CSV 2: quarantine.csv`, `Tải CSV 3: duplicates.csv`):
  - Mỗi tệp lớn (như `clean.csv`) được tách thành nhiều phần (tối đa `15.000` dòng/phần), hệ thống tải tuần tự từng phần rồi kiểm tra khớp số dòng và ghép thành **1 tệp UTF-8 BOM duy nhất** trước khi lưu về máy.
  - Trong khi đang xuất nhiều phần, có thể bấm nút **Huỷ** để dừng ngay lập tức (không tạo tệp thiếu); sau khi hủy các nút tải trở lại bình thường và có thể bấm tải lại.
- **Báo cáo HTML đầy đủ** (12 biểu đồ SVG và 8 mục kiểm toán):
  - Bấm **Xem báo cáo HTML** để xem trực tiếp trong khung an toàn, hoặc **Tải báo cáo HTML** để lưu tệp `.html` về máy. Có thể bật/tắt tùy chọn **Dùng AI viết lại lời văn trong báo cáo** trước khi tạo báo cáo.

---

## 4. Các lỗi thường gặp và cách xử lý

| Hiện tượng / Thông báo | Nguyên nhân | Cách xử lý |
|---|---|---|
| Lỗi đỏ ngay dưới khung chọn tệp (không gửi lên máy chủ) | Chọn sai đuôi khác `.csv`, tên có khoảng trắng/dấu tiếng Việt, tệp rỗng, chọn `> 3` tệp, trùng tên hoặc tổng dung lượng `> 4.200.000 byte` / JSON `>= 4.500.000 byte`. | Đổi tên tệp không dấu không khoảng trắng, bỏ bớt tệp về `1–3` tệp, giảm số dòng hoặc tách nhỏ tệp rồi thử lại. |
| Agent dừng: **Tệp CSV chưa đúng cấu trúc bắt buộc** | Thiếu một hoặc nhiều cột bắt buộc trong 12 cột chuẩn (`record_id`, `record_date`, `branch_id`, `product_id`, `dealer_id`, `channel`, `quantity`, `unit_price`, `unit_cost`, `discount_rate`, `status`, `lead_days` hoặc dạng `src_*`), tệp rỗng hoặc cột số toàn chữ. | Kiểm tra lại dòng tiêu đề và dữ liệu số trong tệp CSV theo đúng mẫu `source_A.csv` / `source_B.csv`, chọn lại tệp và bấm **Chạy lại**. |
| Agent dừng: **Dữ liệu sạch chưa đủ điều kiện phân tích** | Sau làm sạch còn `< 100` dòng sạch, tỷ lệ sạch `< 20%`, hoặc không có giao dịch `COMPLETED`. | Kiểm tra bảng lý do cách ly, bổ sung/sửa dữ liệu hợp lệ rồi bấm **Chạy lại**. |
| Một vài dòng bị sai ngày/giá trị nhưng Agent vẫn **Hoàn tất** | Hệ thống tự động đưa dòng lỗi cục bộ vào danh sách cách ly (`quarantine.csv`) nếu phần dữ liệu sạch còn lại vẫn đạt ngưỡng Gate 2. | Mở tab **Chất lượng** → **Bảng lý do cách ly** hoặc tải `quarantine.csv` để rà soát các dòng bị loại. |
| Bật AI hiện `not_configured` hoặc `failed_fallback` | Máy chủ chưa cấu hình khóa Gemini hoặc phản hồi AI không qua kiểm tra đối soát số liệu. | Không cần thao tác thêm: hệ thống tự giữ nguyên đầy đủ bản phân tích theo luật (`rule-based`), hoặc bấm **Dùng bản rule-based**. |
| Báo quá thời gian chờ (`TIMEOUT` / HTTP `504`) | Kết nối chậm hoặc xử lý quá lâu khi bật AI. | Bấm **Chạy lại** hoặc tắt công tắc AI để chạy chế độ `rule-based` nhanh và ổn định hơn. |
