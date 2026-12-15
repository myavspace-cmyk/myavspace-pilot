import "./demo.css";
import "./globals.css";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import "./typography.css";
import OfflineCleanup from "./OfflineCleanup";
import { offlineEnabled } from "@/lib/offline-gate";

export const metadata = { title: "MyAVSpace pilot", robots: { index: false, follow: false } };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const t = (await cookies()).get("theme")?.value;
  return (
    <html lang="en" data-app-theme={t === "light" || t === "dark" ? t : undefined}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&family=Inter:wght@400;500;600;700&family=Merriweather:wght@700;900&display=swap" rel="stylesheet" />
      </head>
      <body>{children}<OfflineCleanup enabled={offlineEnabled()} /></body>
    </html>
  );
}
