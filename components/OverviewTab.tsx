"use client";

interface OverviewTabProps {
  onStart: () => void;
}

const PIPELINE_FLOW_STEPS = [
  { num: "Bước 1", label: "Dữ liệu" },
  { num: "Bước 2", label: "Làm sạch" },
  { num: "Bước 3", label: "EDA" },
  { num: "Bước 4", label: "KPI & Chẩn đoán" },
  { num: "Bước 5", label: "Báo cáo" },
] as const;

export function OverviewTab({ onStart }: OverviewTabProps) {
  return (
    <section
      id="panel-overview"
      role="tabpanel"
      aria-labelledby="tab-overview"
    >
      <div className="card">
        <h2>Đồng Xanh Analytics — Hệ thống Agent phân tích dữ liệu bán hàng</h2>
        <div className="intro-lines">
          <p>
            Hệ thống tự động kiểm toán cấu trúc CSV, làm sạch dữ liệu và thực
            hiện phân tích mô tả theo chuỗi 4 Skill tuần tự có chốt kiểm tra
            minh bạch.
          </p>
          <p>
            Kết quả phân tích tập trung vào các chỉ số KPI cốt lõi, biến động
            giữa các quý và tỷ lệ trả lại dựa hoàn toàn trên số liệu quan sát,
            không suy diễn nhân quả.
          </p>
          <p>
            Bạn có thể chạy ngay trên bộ dữ liệu có sẵn hoặc tải lên từ 1 đến 3
            tệp CSV để đối chiếu và tổng hợp nhận định theo luật.
          </p>
        </div>

        <h3>Quy trình xử lý 5 bước</h3>
        <div className="pipeline-steps" aria-label="Quy trình 5 bước">
          {PIPELINE_FLOW_STEPS.map((step) => (
            <div key={step.label} className="pipeline-step">
              <span className="pipeline-step-num">{step.num}</span>
              <span className="pipeline-step-label">{step.label}</span>
            </div>
          ))}
        </div>

        <div className="notice-banner notice-banner--warn">
          Dữ liệu giả lập phục vụ thi, không dùng làm số liệu kinh doanh thực
          tế của doanh nghiệp.
        </div>

        <div className="btn-row">
          <button
            type="button"
            className="btn btn-primary btn-large"
            onClick={onStart}
          >
            Bắt đầu
          </button>
        </div>
      </div>
    </section>
  );
}
