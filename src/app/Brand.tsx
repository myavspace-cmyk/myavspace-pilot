import type { Brand } from "@/lib/brand";
import PlatformLogo from "./PlatformLogo";
import CompanyLogoImages from "./CompanyLogoImages";
import PlatformNavImage from "./PlatformNavImage";

const DARK_PLATFORM_LOGO = "/brand/logo-watermark-white.png";

export function BrandLogo({ brand, where, showPlatformLogo = false, platformLogoUrl, platformLogoDarkUrl }: {
  brand: Brand; where: "side" | "top" | "drawer"; showPlatformLogo?: boolean; platformLogoUrl?: string | null; platformLogoDarkUrl?: string | null;
}) {
  const cls = where === "top" ? "logo mlogo brand-logo" : "logo brand-logo";
  if (showPlatformLogo || brand.kind === "platform") return (
    <div className={cls + " brand-platform"} data-testid={`brand-${where}`} data-brand-kind="platform">
      <span className="platform-logo-tile platform-logo-light">
        {platformLogoUrl ?
          <PlatformNavImage key={platformLogoUrl} src={platformLogoUrl} dark={false} /> : <PlatformLogo tile />}
      </span>
      <span className="platform-logo-tile platform-logo-dark">
        <PlatformNavImage key={platformLogoDarkUrl ?? DARK_PLATFORM_LOGO} src={platformLogoDarkUrl ?? DARK_PLATFORM_LOGO} dark />
      </span>
    </div>
  );
  return (
    <div className={cls + (brand.logoUrl ? "" : " brand-fallback")} data-testid={`brand-${where}`} data-brand-kind={brand.kind}>
      {brand.kind === "company" && brand.logoUrl &&
        // eslint-disable-next-line @next/next/no-img-element -- checked company logo route
        <CompanyLogoImages light={brand.logoUrl} dark={brand.logoDarkUrl} name={brand.name} imageClass="brand-img" />}
      <span className="brand-txt"><b className="brand-name">{brand.name}</b>{brand.slogan && where === "side" && <span className="brand-slogan">{brand.slogan}</span>}</span>
    </div>
  );
}

export function BrandMark({ brand }: { brand: Brand }) {
  return <span className="brand-mark" title={brand.name}><b className="brand-name">{brand.name}</b></span>;
}
