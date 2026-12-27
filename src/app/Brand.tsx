import type { Brand } from "@/lib/brand";
import PlatformLogo from "./PlatformLogo";

function PlatformTile() {
  return <span className="platform-logo-tile"><PlatformLogo tile /></span>;
}

export function BrandLogo({ brand, where }: { brand: Brand; where: "side" | "top" | "drawer" }) {
  const cls = where === "top" ? "logo mlogo brand-logo" : "logo brand-logo";
  if (brand.kind === "platform") {
    return <div className={cls + " brand-platform"} data-testid={`brand-${where}`} data-brand-kind="platform"><PlatformTile />{where === "side" && <small>Pilot</small>}</div>;
  }
  return (
    <div className={cls + (brand.logoUrl ? "" : " brand-fallback")} data-testid={`brand-${where}`} data-brand-kind="company">
      <BrandImage brand={brand} />
      <span className="brand-txt"><b className="brand-name">{brand.name}</b>{brand.slogan && where === "side" && <span className="brand-slogan">{brand.slogan}</span>}</span>
    </div>
  );
}

function BrandImage({ brand }: { brand: Brand }) {
  // eslint-disable-next-line @next/next/no-img-element -- this app's checked logo route
  return brand.logoUrl ? <img className="brand-img" src={brand.logoUrl} alt={`${brand.name} logo`} referrerPolicy="no-referrer" /> : <PlatformTile />;
}

export function BrandMark({ brand }: { brand: Brand }) {
  if (brand.kind === "platform") {
    return <span className="brand-mark native" data-testid="brand-mark" data-brand-kind="platform" role="img" aria-label="MyAVSpace" />;
  }
  return (
    <span className="brand-mark" data-testid="brand-mark" data-brand-kind="company" title={brand.slogan ? `${brand.name}: ${brand.slogan}` : brand.name}>
      <BrandImage brand={brand} /><b className="brand-name">{brand.name}</b>
    </span>
  );
}
