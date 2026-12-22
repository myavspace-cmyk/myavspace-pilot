import { monogram, type Brand } from "@/lib/brand";

// Brand blocks for the app shell (company_branding). MyAVSpace keeps its own logo; a company shows its logo (or a
// monogram in its color), name and slogan. Purely visual.
export function BrandLogo({ brand, where }: { brand: Brand; where: "side" | "top" | "drawer" }) {
  const cls = where === "top" ? "logo mlogo brand-logo" : "logo brand-logo";
  if (brand.kind === "platform") {
    return <div className={cls} data-testid={`brand-${where}`} data-brand-kind="platform"><i></i>MyAVSpace{where === "side" && <small>Pilot</small>}</div>;
  }
  return (
    <div className={cls} data-testid={`brand-${where}`} data-brand-kind="company">
      <BrandImage brand={brand} />
      <span className="brand-txt"><b className="brand-name">{brand.name}</b>{brand.slogan && where === "side" && <span className="brand-slogan">{brand.slogan}</span>}</span>
    </div>
  );
}

function BrandImage({ brand }: { brand: Brand }) {
  // eslint-disable-next-line @next/next/no-img-element -- this app's logo route, checked per request; next/image would cache it
  return brand.logoUrl ? <img className="brand-img" src={brand.logoUrl} alt={`${brand.name} logo`} referrerPolicy="no-referrer" />
    : <span className="brand-mono" aria-hidden="true">{monogram(brand.name)}</span>;
}

// Top-right mark next to the bell: the MyAVSpace logo for freelancers and platform admins, the company's for members.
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
