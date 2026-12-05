import Link from "next/link";

export default function NotFound() {
  return (
    <main className="main-container">
      <div className="card">
        <h2>Không tìm thấy trang (404)</h2>
        <p className="muted">
          Đường dẫn bạn vừa truy cập không tồn tại trong hệ thống Đồng Xanh
          Analytics.
        </p>
        <div className="btn-row">
          <Link href="/" className="btn btn-primary">
            Quay về trang chủ
          </Link>
        </div>
      </div>
    </main>
  );
}
