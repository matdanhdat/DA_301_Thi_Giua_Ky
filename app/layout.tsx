import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Đồng Xanh Analytics — Sữa Đồng Xanh",
  description:
    "Data Analytics Agent cho Công ty Thực phẩm Sữa Đồng Xanh",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body className="dx-body">{children}</body>
    </html>
  );
}
