import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dashboard Program Prioritas — Provinsi Riau (2026)",
  description:
    "Agregasi data program prioritas nasional di Provinsi Riau: FLPP, KDMP, Sekolah Rakyat, Revitalisasi Sekolah, dan Ketahanan Pangan.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
