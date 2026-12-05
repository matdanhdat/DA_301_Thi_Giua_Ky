import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Đồng Xanh Analytics",
  description:
    "Hệ thống Agent phân tích doanh thu, chất lượng dữ liệu và tỷ lệ trả lại",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
