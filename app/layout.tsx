import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ทดสอบจอ RGB LED Matrix 96×16",
  description: "ส่งภาพทดสอบขึ้นจอ iPixel Color ผ่าน Web Bluetooth",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="th" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
