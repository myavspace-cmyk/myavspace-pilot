import "./demo.css";
import "./globals.css";
import "./tokens.css";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import "./typography.css";
import AccountFavicon from "./AccountFavicon";
import { InstallListener } from "./PwaInstall";
import SystemBars from "./SystemBars";
import { appearanceViewport } from "@/lib/appearance";

export const metadata = { title: "MyAVSpace pilot", robots: { index: false, follow: false }, icons: { icon: "/api/account-favicon", apple: "/app-icons/192" },
  // iPhone Home Screen app: a solid status bar (no content behind it) that iOS colors for light or dark.
  appleWebApp: { capable: true, statusBarStyle: "default" as const } };

export async function generateViewport() {
  return appearanceViewport((await cookies()).get("theme")?.value);
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const t = (await cookies()).get("theme")?.value;
  return (
    <html lang="en" data-app-theme={t === "light" || t === "dark" ? t : undefined}>
      <head>
        {/* Browsers fetch the manifest without cookies unless asked, so the theme cookie (and with it the installed
            app's colors) would never reach the manifest route. Same origin only, so no cookie leaves the site. */}
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&family=Inter:wght@400;500;600;700&family=Merriweather:wght@700;900&display=swap" rel="stylesheet" />
      </head>
      <body><InstallListener /><SystemBars /><AccountFavicon />{children}</body>
    </html>
  );
}
