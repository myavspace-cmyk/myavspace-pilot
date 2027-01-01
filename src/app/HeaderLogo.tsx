"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import PlatformLogo from "./PlatformLogo";
import CompanyLogoImages from "./CompanyLogoImages";

export default function HeaderLogo({ companyLogoUrl, companyLogoDarkUrl, darkInk = false, showPlatformLogo = false, platformLogoUrl, fallbackName, isPlatformBrand }: {
  companyLogoUrl?: string | null; companyLogoDarkUrl?: string | null; darkInk?: boolean; showPlatformLogo?: boolean; platformLogoUrl?: string | null; fallbackName: string; isPlatformBrand: boolean;
}) {
  const pathname = usePathname();
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [pathname, companyLogoUrl, companyLogoDarkUrl, platformLogoUrl]);
  const src = showPlatformLogo ? platformLogoUrl : companyLogoUrl;
  return (
    <Link href="/" className={`account-header-logo${showPlatformLogo || isPlatformBrand ? "" : " company-mark"}`} aria-label="Go to dashboard">
      {!showPlatformLogo && src && !failed ? <CompanyLogoImages light={src} dark={companyLogoDarkUrl} name={fallbackName} onError={() => setFailed(true)} /> : src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- checked logo route
        <img className={showPlatformLogo ? "custom-platform-header" : undefined} src={src} alt={showPlatformLogo ? "MyAVSpace" : "Company logo"} onError={() => setFailed(true)} />
      ) : (showPlatformLogo || isPlatformBrand) ? <PlatformLogo darkInk={darkInk} /> : <span className="header-brand-name">{fallbackName}</span>}
    </Link>
  );
}
