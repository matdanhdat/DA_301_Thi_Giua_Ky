"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="main-container">
      <div className="card">
        <h2>Đã xảy ra lỗi giao diện</h2>
        <div className="notice-banner notice-banner--error">
          <p style={{ margin: "0 0 6px", fontWeight: 600 }}>
            Ứng dụng gặp sự cố ngoài dự kiến khi hiển thị trang.
          </p>
          <p style={{ margin: 0 }}>
            {error?.message
              ? error.message
              : "Vui lòng tải lại trang hoặc thử lại thao tác."}
          </p>
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => reset()}
          >
            Tải lại
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => window.location.reload()}
          >
            Tải lại toàn trang
          </button>
        </div>
      </div>
    </main>
  );
}
