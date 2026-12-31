"use client";

import { useRef, useState } from "react";
import { saveBranding } from "./branding-actions";
import { tokens, contrast, normalizeHex } from "@/lib/brand";
import LogoEditor, { type LogoEditorHandle } from "./LogoEditor";

type Org = { org_id: string; name: string };
export type BrandingRow = { org_id: string; primary_color: string | null; slogan: string | null; has_logo: boolean; logo_version: number; version: number };
export type BrandingStatus = "on" | "off" | "not-applied";

function BrandingForm({ org, row: r, back }: { org: Org; row?: BrandingRow; back?: "company-admin" }) {
  const color = normalizeHex(r?.primary_color ?? null);
  const t = color ? tokens(color, "light") : null;
  const editor = useRef<LogoEditorHandle>(null);
  const [busy, setBusy] = useState(false);
  const [brandColor, setBrandColor] = useState(color ?? "#8208c9");
  const [conflict, setConflict] = useState(false);
  return <form action={saveBranding} className="form" encType="multipart/form-data" data-testid="branding-form" style={{ marginBottom: 16 }}
    onSubmit={e => {
      if (busy || !editor.current?.prepare()) { e.preventDefault(); return; }
      const clear = new FormData(e.currentTarget).get("clear_logo") === "1";
      const file = e.currentTarget.elements.namedItem("logo") as HTMLInputElement | null;
      if (clear && file?.files?.length) { e.preventDefault(); setConflict(true); } else setConflict(false);
    }}>
    <input type="hidden" name="org" value={org.org_id} />
    {back && <input type="hidden" name="back" value={back} />}
    <input type="hidden" name="version" value={String(r?.version ?? 0)} />
    <h3 style={{ margin: 0 }}>{org.name}</h3>
    <label className="f">Brand color<input type="color" name="color" value={brandColor} onChange={e => setBrandColor(e.target.value)} data-testid="branding-color" /></label>
    <label className="f">Slogan<input name="slogan" maxLength={80} defaultValue={r?.slogan ?? ""} placeholder="Up to 80 characters" data-testid="branding-slogan" /></label>
    <LogoEditor ref={editor} org={org.org_id} hasLogo={r?.has_logo ?? false} logoVersion={r?.logo_version ?? 0}
      brandColor={brandColor} onBusy={setBusy} />
    {r?.has_logo && <label className="row small" style={{ gap: 6 }}><input type="checkbox" name="clear_logo" value="1" style={{ width: "auto" }} /> Remove the current logo</label>}
    {conflict && <p className="flash err" role="alert">Choose either a replacement logo or removal of the current logo.</p>}
    {t && <p className="small mut" data-testid="branding-contrast">Buttons use {t.pri} with {t.onpri === "#ffffff" ? "white" : "black"} text ({contrast(t.pri, t.onpri).toFixed(1)}:1). Colors are adjusted automatically to stay readable in light and dark mode.</p>}
    <button className="btn pri" data-testid="branding-save" disabled={busy}>Save branding</button>
  </form>;
}

export default function BrandingEditor({ orgs, rows, status, back }: { orgs: Org[]; rows: BrandingRow[]; status: BrandingStatus; back?: "company-admin" }) {
  return <section className="box sec" id="branding" data-testid="branding-editor">
    <div className="bh"><h2>Company branding</h2></div>
    <p className="small mut" style={{ marginBottom: 12 }}>Your logo, name, slogan and color appear in the header and on buttons, navigation, calendars and cards for everyone in your company. Freelancers and other companies never see it.</p>
    {status !== "on" ? <p className="small mut" data-testid="branding-unavailable">{status === "off"
      ? "Company branding is switched off for now."
      : "Branding settings are available once the database update is applied."}</p>
      : orgs.map(org => <BrandingForm key={org.org_id} org={org} row={rows.find(r => r.org_id === org.org_id)} back={back} />)}
  </section>;
}
