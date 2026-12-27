"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import PlatformLogo from "./PlatformLogo";

export default function HeaderLogo({ companyLogoUrl, darkInk = false }: { companyLogoUrl?: string | null; darkInk?: boolean }) {
  const pathname = usePathname();
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [pathname, companyLogoUrl]);

  return (
    <Link href="/" className="account-header-logo" aria-label="Go to dashboard">
      {companyLogoUrl && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- checked company logo route
        <img src={companyLogoUrl} alt="Company logo" onError={() => setFailed(true)} />
      ) : <PlatformLogo darkInk={darkInk} />}
    </Link>
  );
}
