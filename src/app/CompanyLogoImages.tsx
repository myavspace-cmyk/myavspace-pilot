// Both URLs are supplied by the membership-checked company logo route.
// With a single logo, use it in both appearances.
export default function CompanyLogoImages({ light, dark, name, imageClass, onError }: {
  light: string; dark?: string | null; name: string; imageClass?: string; onError?: () => void;
}) {
  if (!dark) return <img className={imageClass} src={light} alt={name + " logo"} referrerPolicy="no-referrer" onError={onError} />;
  return <>
    <span className="company-logo-light">
      {/* eslint-disable-next-line @next/next/no-img-element -- membership-checked logo */}
      <img className={imageClass} src={light} alt={name + " logo"} referrerPolicy="no-referrer" onError={onError} />
    </span>
    {dark && <span className="company-logo-dark">
      {/* eslint-disable-next-line @next/next/no-img-element -- membership-checked logo */}
      <img className={imageClass} src={dark} alt={name + " logo"} referrerPolicy="no-referrer" onError={onError} />
    </span>}
  </>;
}
