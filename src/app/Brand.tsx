import type { Brand } from "@/lib/brand";
import PlatformLogo from "./PlatformLogo";

export function BrandLogo({ brand, where, showPlatformLogo = false, platformLogoUrl, platformLogoDarkUrl }: {
  brand: Brand; where: "side" | "top" | "drawer"; showPlatformLogo?: boolean; platformLogoUrl?: string | null; platformLogoDarkUrl?: string | null;
}) {
  const cls = where === "top" ? "logo mlogo brand-logo" : "logo brand-logo";
  if (showPlatformLogo) return (
    <div className={cls + " brand-platform"} data-testid={`brand-${where}`} data-brand-kind="platform">
      <span className={"platform-logo-tile" + (platformLogoDarkUrl ? " platform-logo-light" : "")}>
        {platformLogoUrl ?
          // eslint-disable-next-line @next/next/no-img-element -- validated platform logo
          <img src={platformLogoUrl} alt="MyAVSpace" className="platform-custom-logo" /> : <PlatformLogo tile />}
      </span>
      {platformLogoDarkUrl && <span className="platform-logo-tile platform-logo-dark">
        {/* eslint-disable-next-line @next/next/no-img-element -- validated platform logo */}
        <img src={platformLogoDarkUrl} alt="MyAVSpace" className="platform-custom-logo" />
      </span>}
    </div>
  );
  return (
    <div className={cls + (brand.logoUrl ? "" : " brand-fallback")} data-testid={`brand-${where}`} data-brand-kind={brand.kind}>
      {brand.kind === "company" && brand.logoUrl &&
        // eslint-disable-next-line @next/next/no-img-element -- checked company logo route
        <img className="brand-img" src={brand.logoUrl} alt={`${brand.name} logo`} referrerPolicy="no-referrer" />}
      <span className="brand-txt"><b className="brand-name">{brand.kind === "company" ? brand.name : "Workspace"}</b>{brand.slogan && where === "side" && <span className="brand-slogan">{brand.slogan}</span>}</span>
    </div>
  );
}

export function BrandMark({ brand }: { brand: Brand }) {
  return <span className="brand-mark" title={brand.name}><b className="brand-name">{brand.name}</b></span>;
}
