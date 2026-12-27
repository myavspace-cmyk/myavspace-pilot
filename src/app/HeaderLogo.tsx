"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import PlatformLogo from "./PlatformLogo";

export default function HeaderLogo({ platform, companyLogoUrl }: { platform: boolean; companyLogoUrl?: string | null }) {
  const pathname = usePathname();
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const refresh = () => { setRevision((n) => n + 1); setFailed(false); };
    refresh();
    window.addEventListener("mavs-favicon-refresh", refresh);
    return () => window.removeEventListener("mavs-favicon-refresh", refresh);
  }, [pathname, companyLogoUrl]);

  const src = companyLogoUrl || "/api/account-favicon" + (revision ? "?v=" + revision : "");
  return (
    <Link href="/" className="account-header-logo" aria-label="Go to dashboard">
      {platform || failed ? <PlatformLogo /> : (
        // eslint-disable-next-line @next/next/no-img-element -- session-authorized logo
        <img src={src} alt="Account logo" onError={() => setFailed(true)} />
      )}
    </Link>
  );
}
