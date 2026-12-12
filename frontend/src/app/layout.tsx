import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "SkyLink Sentinel — Satellite Ground Station Reliability Platform",
  description:
    "Real-time LEO satellite tracking (CelesTrak + Skyfield), ITU-R P.618 weather intelligence, ESP32 antenna monitoring, and fault diagnosis.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen liquid-ambient-bg text-slate-100 antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
