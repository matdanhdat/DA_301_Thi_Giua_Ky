import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Agent Đề 03",
  description: "Module 00 - Khung dự án Next.js",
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
