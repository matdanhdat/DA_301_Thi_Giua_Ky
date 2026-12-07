"use client";

interface OverviewTabProps {
  onStart: () => void;
}

const PIPELINE_FLOW_STEPS = [
  { step: "1", num: "Bước 1", label: "Dữ liệu", desc: "Chọn Đề 03 hoặc CSV tải lên" },
  { step: "2", num: "Bước 2", label: "Làm sạch", desc: "Kiểm toán & tách dòng lỗi" },
  { step: "3", num: "Bước 3", label: "EDA", desc: "Phân phối, 12 tháng, giả thuyết" },
  { step: "4", num: "Bước 4", label: "KPI & Chẩn đoán", desc: "6 KPI, phân rã Q3 → Q4" },
  { step: "5", num: "Bước 5", label: "Báo cáo", desc: "Xuất CSV & báo cáo HTML" },
] as const;

const QUICK_GUIDE_ITEMS = [
  {
    step: "1",
    title: "Chọn nguồn dữ liệu",
    desc: "Dùng bộ dữ liệu mẫu Đề 03 có sẵn hoặc tải lên 1–3 tệp CSV từ máy bạn.",
  },
  {
    step: "2",
    title: "Chạy Agent tự động",
    desc: "Hệ thống chạy tuần tự 4 Skill kiểm toán, chuẩn hóa, tính KPI và phân rã biến động.",
  },
  {
    step: "3",
    title: "Đọc kết quả & xuất báo cáo",
    desc: "Mở các tab Chất lượng, EDA, KPI & Chẩn đoán hoặc tải CSV sạch và báo cáo HTML.",
  },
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
    title: "Insight minh bạch",
    desc: "Tổng hợp nhận định và đề xuất theo luật (rule-based); tùy chọn diễn đạt lại bằng Gemini có kiểm tra khóa số liệu gốc.",
    tone: "navy",
  },
  {
    id: "reliable",
    title: "Đối soát đầy đủ",
    desc: "Đối soát cân bằng số dòng thô, tách riêng dòng cách ly và bản trùng, công khai các chốt kiểm tra và giới hạn kết luận.",
    tone: "green",
  },
] as const;

function renderStepIcon(step: (typeof PIPELINE_FLOW_STEPS)[number]["step"]) {
  switch (step) {
    case "1":
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <ellipse cx="10" cy="5.5" rx="6" ry="2.4" stroke="currentColor" strokeWidth="1.7" />
          <path d="M4 5.5V10C4 11.3 6.7 12.4 10 12.4C13.3 12.4 16 11.3 16 10V5.5" stroke="currentColor" strokeWidth="1.7" />
          <path d="M4 10V14.5C4 15.8 6.7 16.9 10 16.9C13.3 16.9 16 15.8 16 14.5V10" stroke="currentColor" strokeWidth="1.7" />
        </svg>
      );
    case "2":
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M3.5 4.5H16.5L11.5 10.5V15.5L8.5 14V10.5L3.5 4.5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        </svg>
      );
    case "3":
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M3.5 16.5H16.5M6 14V10M10 14V6M14 14V8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "4":
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M3.5 14L8 9.5L11 12L16.5 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M13 6H16.5V9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "5":
      return (
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <rect x="4" y="3" width="12" height="14" rx="2" stroke="currentColor" strokeWidth="1.7" />
          <path d="M7 7.5H13M7 10.5H13M7 13.5H10.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
  }
}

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
  function handleScrollToGuide() {
    const target = document.getElementById("overview-quick-guide");
    if (target) {
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "start",
      });
    }
  }

  return (
    <section
      id="panel-overview"
      role="tabpanel"
      aria-labelledby="tab-overview"
      className="panel-transition"
    >
      <div className="hero-banner">
        <span className="hero-geo hero-geo--arc" aria-hidden="true" />
        <span className="hero-geo hero-geo--ring" aria-hidden="true" />
        <div className="hero-banner-content">
          <span className="hero-eyebrow">
            Hệ thống Agent phân tích dữ liệu bán hàng
          </span>
          <h2 className="hero-title">
            Khám phá dữ liệu. Kiến tạo quyết định.
          </h2>
          <p className="hero-subtitle">
            Kiểm toán cấu trúc CSV, làm sạch có đối soát, phân tích EDA, đo
            lường 6 chỉ số KPI và chẩn đoán biến động Q3 → Q4 hoàn toàn trên số
            liệu quan sát.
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
            <button
              type="button"
              className="btn btn-hero-secondary btn-large"
              onClick={handleScrollToGuide}
            >
              <span>Xem hướng dẫn nhanh</span>
              <svg
                width="18"
                height="18"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M10 4.5V15.5M5.5 11L10 15.5L14.5 11"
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

      <div className="central-question-card">
        <div className="central-question-badge">
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
            <path d="M8.3 7.8C8.6 6.9 9.3 6.4 10.2 6.4C11.3 6.4 12.1 7.1 12.1 8.1C12.1 9 11.4 9.5 10.6 10C10.1 10.3 10 10.6 10 11.3M10 13.7V13.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span>Câu hỏi trung tâm của đề</span>
        </div>
        <p className="central-question-text">
          “Khu vực/kênh/ngành hàng nào giải thích thay đổi doanh thu ghi nhận và
          tỷ lệ hàng trả lại từ Q3 sang Q4 năm 2025?”
        </p>
      </div>

      <div className="card">
        <h3>Quy trình 5 bước (do 4 Skill của Agent thực hiện)</h3>
        <div className="pipeline-steps" aria-label="Quy trình 5 bước">
          {PIPELINE_FLOW_STEPS.map((item) => (
            <div key={item.label} className="pipeline-step-card">
              <div className="pipeline-step-head">
                <span className="pipeline-step-circle" aria-hidden="true">
                  {renderStepIcon(item.step)}
                </span>
                <span className="pipeline-step-num">
                  {item.step}. {item.num}
                </span>
              </div>
              <span className="pipeline-step-label">{item.label}</span>
              <span className="pipeline-step-desc">{item.desc}</span>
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

        <div id="overview-quick-guide" className="overview-guide-box">
          <div className="overview-guide-head">
            <h3>Hướng dẫn nhanh (3 bước sử dụng)</h3>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onStart}
            >
              Đi tới tab Dữ liệu
            </button>
          </div>
          <ol className="idle-guide-steps">
            {QUICK_GUIDE_ITEMS.map((item) => (
              <li key={item.step} className="idle-guide-step">
                <span className="idle-guide-num" aria-hidden="true">
                  {item.step}
                </span>
                <div className="idle-guide-body">
                  <strong>{item.title}</strong>
                  <p>{item.desc}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="notice-banner notice-banner--warn" style={{ marginTop: 16 }}>
          Dữ liệu giả lập phục vụ thi, không dùng làm số liệu kinh doanh thực
          tế của doanh nghiệp.
        </div>
      </div>
    </section>
  );
}
