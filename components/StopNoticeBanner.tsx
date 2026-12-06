"use client";

interface StopNoticeBannerProps {
  code: string;
  message: string;
}

interface FormattedStopMessage {
  title: string;
  detail: string;
  guidance: string;
}

function cleanTechnicalTokens(raw: string): string {
  return raw
    .replace(/^Gate 1 không đạt cấu trúc tệp:\s*/i, "Tệp chưa đạt kiểm tra cấu trúc đầu vào: ")
    .replace(/MISSING_COLUMNS:\s*Thiếu các cột bắt buộc sau ánh xạ:\s*/g, "thiếu cột bắt buộc: ")
    .replace(/EMPTY_FILE:\s*/g, "tệp đang rỗng: ")
    .replace(/HEADER_ONLY:\s*/g, "tệp chỉ có dòng tiêu đề, chưa có dữ liệu: ")
    .replace(/NUMERIC_ALL_TEXT:\s*/g, "cột số không có giá trị số hợp lệ: ")
    .replace(/^Gate 2 chặn:\s*/i, "Dữ liệu chưa đủ điều kiện phân tích: ")
    .replace(/\b(?:CLEAN_TOO_FEW|CLEAN_RATIO_TOO_LOW|NO_COMPLETED)\s*\(([^)]+)\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatFriendlyStopMessage(
  code: string,
  rawMessage: string
): FormattedStopMessage {
  const detail = cleanTechnicalTokens(rawMessage);

  if (code === "GATE1_FAILED") {
    let guidance =
      "Vui lòng kiểm tra lại cấu trúc và nội dung tệp CSV tải lên rồi bấm «Chạy lại».";
    if (rawMessage.includes("MISSING_COLUMNS")) {
      guidance =
        "Cách xử lý: Kiểm tra dòng tiêu đề của tệp CSV, bổ sung đầy đủ các cột bị thiếu (theo đúng chuẩn 12 cột như source_A.csv / source_B.csv), rồi chọn lại tệp và bấm «Chạy lại».";
    } else if (
      rawMessage.includes("EMPTY_FILE") ||
      rawMessage.includes("HEADER_ONLY")
    ) {
      guidance =
        "Cách xử lý: Chọn tệp CSV có cả dòng tiêu đề và các dòng dữ liệu giao dịch hợp lệ, rồi bấm «Chạy lại».";
    } else if (rawMessage.includes("NUMERIC_ALL_TEXT")) {
      guidance =
        "Cách xử lý: Kiểm tra các cột số (số lượng, đơn giá, giá vốn, tỷ lệ giảm giá, số ngày giao) để đảm bảo có giá trị số hợp lệ, rồi chọn lại tệp và bấm «Chạy lại».";
    }
    return {
      title: "Agent đã dừng: Tệp CSV chưa đúng cấu trúc bắt buộc",
      detail,
      guidance,
    };
  }

  if (
    code === "GATE2_BLOCKED" ||
    code === "CLEAN_TOO_FEW" ||
    code === "CLEAN_RATIO_TOO_LOW" ||
    code === "NO_COMPLETED"
  ) {
    return {
      title: "Agent đã dừng: Dữ liệu sạch chưa đủ điều kiện phân tích",
      detail,
      guidance:
        "Cách xử lý: Kiểm tra lại chất lượng dữ liệu (cần tối thiểu 100 dòng sạch, tỷ lệ dữ liệu sạch từ 20% trở lên và có ít nhất 1 giao dịch COMPLETED hợp lệ), bổ sung hoặc chỉnh tệp CSV rồi bấm «Chạy lại».",
    };
  }

  if (code === "RECONCILIATION_FAILED" || code === "JOIN_INTEGRITY_FAILED") {
    return {
      title: "Agent đã dừng: Kiểm tra đối soát hoặc nối bảng không khớp",
      detail,
      guidance:
        "Cách xử lý: Kiểm tra lại mã giao dịch (record_id) và tính đầy đủ của dữ liệu đầu vào rồi thử chạy lại.",
    };
  }

  return {
    title: "Agent đã dừng tại chốt kiểm tra dữ liệu",
    detail,
    guidance:
      "Cách xử lý: Kiểm tra lại tệp CSV đầu vào hoặc mở tab «Agent & Báo cáo» để xem chi tiết chốt kiểm tra, sau đó bấm «Chạy lại».",
  };
}

export function StopNoticeBanner({ code, message }: StopNoticeBannerProps) {
  const formatted = formatFriendlyStopMessage(code, message);
  return (
    <div
      className="notice-banner notice-banner--warn"
      role="alert"
      style={{ marginTop: 14 }}
    >
      <p
        style={{
          margin: "0 0 6px",
          fontWeight: 700,
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          style={{ color: "var(--orange)", flexShrink: 0 }}
        >
          <path
            d="M10 3L18 17H2L10 3Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path
            d="M10 8V12M10 14.5H10.01"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
        <span>{formatted.title}</span>
      </p>
      <p style={{ margin: "0 0 6px" }}>{formatted.detail}</p>
      <p style={{ margin: 0, fontSize: "13.5px" }}>{formatted.guidance}</p>
    </div>
  );
}
