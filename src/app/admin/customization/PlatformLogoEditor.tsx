"use client";
import { useEffect, useState } from "react";
import { HEADER_LOGO_SIZE, PLATFORM_LOGO_KINDS, platformNavLogoUrl, type PlatformLogoAssets, type PlatformLogoKind } from "@/lib/platform-logo-assets";

const labels: Record<PlatformLogoKind, string> = {
  app_icon: "Phone app icon", header: "Header logo", sidebar: "Side menu logo (light mode)", sidebar_dark: "Side menu logo (dark mode)",
  watermark: "Faded Dashboard logo (light mode)", watermark_dark: "Faded Dashboard logo (dark mode)", favicon: "Browser tab icon (favicon)",
};
function LogoControl({ kind, version, hasLogo, sidebarFallbackVersion, action }: {
  kind: PlatformLogoKind; version: number; hasLogo: boolean; sidebarFallbackVersion: number; action: (f: FormData) => void | Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { if (localUrl) URL.revokeObjectURL(localUrl); }, [localUrl]);
  const saved = kind === "app_icon" ? `/app-icons/192?v=${version}` : platformNavLogoUrl(kind, version);
  const fallback = kind === "app_icon" ? "/app-icons/192" :
    kind === "sidebar_dark" && sidebarFallbackVersion ? platformNavLogoUrl("sidebar", sidebarFallbackVersion) :
    kind === "favicon" ? "/brand/mavs-favicon.svg" : kind === "header" || kind === "watermark_dark" ? "/brand/logo-watermark-white.png" : "/brand/logo-watermark-dark.png";
  const src = localUrl ?? (hasLogo && !failed ? saved : fallback);
  return <form action={action} className="box sec form">
    <h2 className="full">{labels[kind]}</h2>
    <input type="hidden" name="kind" value={kind} />
    <input type="hidden" name="version" value={version} />
    <div className="full">
      <p className="small mut">{localUrl ? "Selected image preview" : hasLogo ? "Saved image preview" :
        kind === "sidebar_dark" ? "Light-mode logo fallback preview" : "Default image preview"}</p>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: kind === "app_icon" || kind === "favicon" ? 112 : kind === "header" ? HEADER_LOGO_SIZE.width * 0.4 : 220,
        boxSizing: kind === "header" ? "content-box" : undefined, maxWidth: kind === "header" ? "calc(100% - 18px)" : "100%", height: kind === "app_icon" || kind === "favicon" ? 112 : kind === "header" ? HEADER_LOGO_SIZE.height * 0.4 : 76, padding: 8, border: "1px solid var(--line)",
        borderRadius: 4, background: kind === "sidebar_dark" && (localUrl || (hasLogo && !failed)) ? "var(--side)" : kind === "watermark_dark" ? "var(--side)" :
          kind === "header" ? "var(--brand)" : "white" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- validated image or local file preview */}
        <img src={src} alt={`${labels[kind]} preview`} onError={() => setFailed(true)}
          style={{ width: "100%", height: "100%", objectFit: "contain" }} />
      </div>
      {failed && <p className="small mut">Saved preview unavailable. Showing the default image.</p>}
    </div>
    <label className="f full">Upload PNG
      <input type="file" name="logo" accept="image/png" onChange={e => {
        const next = e.target.files?.[0] ?? null;
        setFile(next); setFailed(false); setLocalUrl(next ? URL.createObjectURL(next) : null);
      }} />
    </label>
    <p className="small mut full">{kind === "favicon" ? "A square PNG works best (for example 64 × 64). It shows in the browser tab for anyone without a company logo." : kind === "watermark" ? "Shown faded in the corner of the Dashboard in light mode. Use a dark logo on a transparent background." : kind === "watermark_dark" ? "Shown faded in the corner of the Dashboard in dark mode. Use a white logo on a transparent background." : kind === "app_icon" ? "A square PNG works best. The icon is fitted on a white background." : kind === "header" ? `Header standard: ${HEADER_LOGO_SIZE.width} × ${HEADER_LOGO_SIZE.height} pixels (PNG), white logo on a transparent background. It shows straight on the purple header. A solid background color is removed automatically, and the logo is centered on the standard frame.` : "Original colors are preserved."} Maximum file size 512 KB.</p>
    <div className="row full">
      <button className="btn pri" name="operation" value="upload" disabled={!file}>Save {labels[kind].toLowerCase()}</button>
      {hasLogo && <button className="btn ghost" name="operation" value="clear" disabled={!!file}>Restore default</button>}
    </div>
  </form>;
}
export default function PlatformLogoEditor({ assets, action }: {
  assets: PlatformLogoAssets; action: (f: FormData) => void | Promise<void>;
}) {
  return <section aria-label="Platform logos">
    <p className="sub">Each image is saved separately. Company logos and colors continue to follow the existing branding rules.</p>
    {PLATFORM_LOGO_KINDS.filter(kind => !assets[kind].missing).map(kind => <LogoControl key={`${kind}-${assets[kind].version}`} kind={kind}
      {...assets[kind]} sidebarFallbackVersion={assets.sidebar.hasLogo ? assets.sidebar.version : 0} action={action} />)}
  </section>;
}
