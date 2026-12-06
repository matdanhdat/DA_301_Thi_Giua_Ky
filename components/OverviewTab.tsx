"use client";

interface OverviewTabProps {
  onStart: () => void;
}

const PIPELINE_FLOW_STEPS = [
  { step: "1", num: "Bước 1", label: "Dữ liệu" },
  { step: "2", num: "Bước 2", label: "Làm sạch" },
  { step: "3", num: "Bước 3", label: "EDA" },
  { step: "4", num: "Bước 4", label: "KPI & Chẩn đoán" },
  { step: "5", num: "Bước 5", label: "Báo cáo" },
] as const;

const VALUE_CARDS = [
  {
    id: "comprehensive",
    title: "Phân tích toàn diện",
    desc: "Tính đủ 6 chỉ số KPI cốt lõi (Q3, Q4, cả năm), phân rã doanh thu theo 4 chiều và kiểm định tỷ lệ trả lại theo 5 chiều.",
    tone: "blue",
  },
  {
    id: "automated",
    title: "Tự động xử lý",
    desc: "Chạy tuần tự chuỗi 4 Skill từ kiểm tra cấu trúc Gate 1, chuẩn hóa, làm sạch, nối bảng đến tổng hợp và xuất tệp CSV/HTML.",
    tone: "sky",
  },
  {
    id: "insights",
    title: "Insight thông minh",
    desc: "Tổng hợp nhận định và đề xuất theo luật (rule-based) minh bạch; tùy chọn diễn đạt lại bằng Gemini có kiểm tra khóa số liệu.",
    tone: "navy",
  },
  {
    id: "reliable",
    title: "Đáng tin cậy",
    desc: "Đối soát cân bằng 100% số dòng thô, tách riêng dòng cách ly và bản trùng, công khai các chốt kiểm tra và giới hạn kết luận.",
    tone: "green",
  },
] as const;

function renderValueIcon(id: (typeof VALUE_CARDS)[number]["id"]) {
  switch (id) {
    case "comprehensive":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M4 19H20M6 16V10M11 16V5M16 16V8"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
    case "automated":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M13 3L5 14H12L11 21L19 10H12L13 3Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "insights":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M9 18H15M10 21H14M12 3C8.69 3 6 5.69 6 9C6 11.22 7.21 13.16 9 14.2V15.5C9 15.78 9.22 16 9.5 16H14.5C14.78 16 15 15.78 15 15.5V14.2C16.79 13.16 18 11.22 18 9C18 5.69 15.31 3 12 3Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "reliable":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 3L19 6V11.5C19 16.05 16.02 19.62 12 21C7.98 19.62 5 16.05 5 11.5V6L12 3Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M8.8 12.1L11 14.3L15.4 9.8"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

export function OverviewTab({ onStart }: OverviewTabProps) {
  return (
    <section
      id="panel-overview"
      role="tabpanel"
      aria-labelledby="tab-overview"
      className="panel-transition"
    >
      <div className="hero-banner">
        <div className="hero-banner-content">
          <span className="hero-eyebrow">
            Hệ thống Agent phân tích dữ liệu bán hàng
          </span>
          <h2 className="hero-title">
            Khám phá dữ liệu. Kiến tạo quyết định.
          </h2>
          <p className="hero-subtitle">
            Tự động kiểm toán cấu trúc CSV, làm sạch có đối soát, phân tích EDA,
            đo lường KPI và chẩn đoán biến động Q3 → Q4 hoàn toàn trên số liệu
            quan sát.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="btn btn-hero btn-large"
              onClick={onStart}
            >
              <span>Bắt đầu</span>
              <svg
                width="18"
                height="18"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M4.5 10H15.5M11 5.5L15.5 10L11 14.5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Quy trình xử lý 5 bước</h3>
        <div className="pipeline-steps" aria-label="Quy trình 5 bước">
          {PIPELINE_FLOW_STEPS.map((item) => (
            <div key={item.label} className="pipeline-step">
              <div className="pipeline-step-head">
                <span className="pipeline-step-circle" aria-hidden="true">
                  {item.step}
                </span>
                <span className="pipeline-step-connector" aria-hidden="true" />
              </div>
              <span className="pipeline-step-num">{item.num}</span>
              <span className="pipeline-step-label">{item.label}</span>
            </div>
          ))}
        </div>

        <div className="value-grid">
          {VALUE_CARDS.map((card) => (
            <div key={card.id} className="value-card">
              <div className={`value-icon value-icon--${card.tone}`}>
                {renderValueIcon(card.id)}
              </div>
              <div className="value-card-body">
                <h4>{card.title}</h4>
                <p>{card.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="notice-banner notice-banner--warn" style={{ marginTop: 16 }}>
          Dữ liệu giả lập phục vụ thi, không dùng làm số liệu kinh doanh thực
          tế của doanh nghiệp.
        </div>
      </div>
    </section>
  );
}
