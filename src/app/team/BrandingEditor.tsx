import { saveBranding } from "./branding-actions";
import { tokens, contrast, normalizeHex } from "@/lib/brand";

type Org = { org_id: string; name: string };
export type BrandingRow = { org_id: string; primary_color: string | null; slogan: string | null; has_logo: boolean; logo_version: number; version: number };
export type BrandingStatus = "on" | "off" | "not-applied";

// Company branding settings for admins (company_branding switch). Shows the accessible colors that will be used. Each
// form carries the version it was loaded at, so a save from an out-of-date page is refused instead of overwriting.
export default function BrandingEditor({ orgs, rows, status, back }: { orgs: Org[]; rows: BrandingRow[]; status: BrandingStatus; back?: "company-admin" }) {
  return (
    <section className="box sec" id="branding" data-testid="branding-editor">
      <div className="bh"><h2>Company branding</h2></div>
      <p className="small mut" style={{ marginBottom: 12 }}>Your logo, name, slogan and color appear in the header and on buttons, navigation, calendars and cards for everyone in your company, including staff, labor and warehouse teams. Freelancers and other companies never see it.</p>
      {status !== "on" ? <p className="small mut" data-testid="branding-unavailable">{status === "off"
        ? "Company branding is switched off for now."
        : "Branding settings are available once the database update is applied."}</p> : orgs.map((o) => {
        const r = rows.find((x) => x.org_id === o.org_id);
        const c = normalizeHex(r?.primary_color ?? null);
        const t = c ? tokens(c, "light") : null;
        return (
          <form key={o.org_id} action={saveBranding} className="form" encType="multipart/form-data" data-testid="branding-form" style={{ marginBottom: 16 }}>
            <input type="hidden" name="org" value={o.org_id} />
            {back && <input type="hidden" name="back" value={back} />}
            <input type="hidden" name="version" value={String(r?.version ?? 0)} />
            <h3 style={{ margin: 0 }}>{o.name}</h3>
            <label className="f">Brand color<input type="color" name="color" defaultValue={c ?? "#8208c9"} data-testid="branding-color" /></label>
            <label className="f">Slogan<input name="slogan" maxLength={80} defaultValue={r?.slogan ?? ""} placeholder="Up to 80 characters" data-testid="branding-slogan" /></label>
            <label className="f">Logo<input type="file" name="logo" accept="image/png" data-testid="branding-logo" /></label>
            <p className="small mut" style={{ margin: 0 }}>PNG, up to 512 KB and 2048 x 2048 pixels. Larger logos are scaled down to fit 256 x 256.</p>
            {r?.has_logo && <label className="row small" style={{ gap: 6 }}><input type="checkbox" name="clear_logo" value="1" style={{ width: "auto" }} /> Remove the current logo</label>}
            {t && <p className="small mut" data-testid="branding-contrast">Buttons use {t.pri} with {t.onpri === "#ffffff" ? "white" : "black"} text ({contrast(t.pri, t.onpri).toFixed(1)}:1). Colors are adjusted automatically to stay readable in light and dark mode.</p>}
            <button className="btn pri" data-testid="branding-save">Save branding</button>
          </form>);
      })}
    </section>
  );
}
