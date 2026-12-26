"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

// The account favicon endpoint serves session-authorized logos and initials.
// Refresh it after navigation and after a personal logo is saved.
export default function HeaderLogo({ platform, lightInk }: { platform: boolean; lightInk: boolean }) {
  const pathname = usePathname();
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const refresh = () => { setRevision((n) => n + 1); setFailed(false); };
    refresh();
    window.addEventListener("mavs-favicon-refresh", refresh);
    return () => window.removeEventListener("mavs-favicon-refresh", refresh);
  }, [pathname]);

  const src = platform
    ? (lightInk ? "/brand/logo-watermark-white.png" : "/brand/logo-watermark-dark.png")
    : "/api/account-favicon" + (revision ? "?v=" + revision : "");
  return (
    <Link href="/" className="account-header-logo" aria-label="Go to dashboard">
      {failed ? <span>{platform ? "MyAVSpace" : "Dashboard"}</span> : (
        // eslint-disable-next-line @next/next/no-img-element -- session-authorized logo endpoint
        <img src={src} alt={platform ? "MyAVSpace" : "Account logo"} onError={() => setFailed(true)} />
      )}
    </Link>
  );
}
