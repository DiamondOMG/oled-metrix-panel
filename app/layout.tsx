import type { Metadata, Viewport } from "next";
import { Pwa } from "./pwa";
import "./globals.css";

export const metadata: Metadata = {
  title: "ป้ายไฟ · Pixel Home",
  description: "ป้ายกาแฟและกิจกรรมครอบครัว 96×16",
  icons: { apple: "/panel-192.png", icon: "/panel-192.png" },
};

export const viewport: Viewport = {
  themeColor: "#101011",
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="th" className="h-full antialiased">

      <body className="min-h-full flex flex-col">{children}<Pwa /></body>
    </html>
  );
}
