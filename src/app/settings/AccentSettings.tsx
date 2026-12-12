import type { SupabaseClient } from "@supabase/supabase-js";
import { derive, normHex } from "@/lib/contrast";
import { saveMyAccent, saveOrgAccent } from "./accent-actions";

// Custom colors (flag "brand_overrides", ships off). Fail-closed: nothing renders unless the flag check says on.
const Swatch = ({ hex, label }: { hex: string | null; label: string }) => {
  const d = hex ? derive(hex, "light") : null;
  return <span className="small" data-testid="accent-swatch"><span aria-hidden="true" style={{ display: "inline-block", width: 14, height: 14, borderRadius: 4, background: d?.accent ?? "var(--brand)", verticalAlign: "-2px", marginRight: 6 }} />{label}{d ? ` (${d.accent})` : ""}</span>;
};

type Company = { org_id: string; name: string; admin: boolean } | null;
export type AccentData = { error: true } | { error: false; source: string; mine: string | null; org: string | null; company: Company };

/** Loads the section's data in the page (so the section itself renders synchronously). null = feature off. */
export async function loadAccentSettings(sb: SupabaseClient, userId: string, company: Company): Promise<AccentData | null> {
  const on = await sb.rpc("feature_on", { p_key: "brand_overrides" });
  if (on.error || on.data !== true) return null;
  const [meQ, orgQ] = await Promise.all([
    sb.from("profiles").select("accent_source, accent_color").eq("id", userId).maybeSingle(),
    company ? sb.from("orgs").select("accent_color").eq("id", company.org_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  if (meQ.error || orgQ.error) return { error: true };
  const me = (meQ.data ?? {}) as { accent_source?: string; accent_color?: string | null };
  return { error: false, source: me.accent_source ?? "company", mine: normHex(me.accent_color), org: normHex((orgQ.data as { accent_color?: string | null } | null)?.accent_color), company };
}

export default function AccentSettings({ data }: { data: AccentData | null }) {
  if (!data) return null;
  if (data.error) return <section className="box" id="colors"><div className="bh"><h2>Colors</h2></div><div className="flash err" role="alert">Couldn&apos;t load your color settings.</div></section>;
  const { source: src, mine, org: orgColor, company } = data;
  return (
    <section className="box" id="colors" data-testid="accent-settings" aria-labelledby="colors-h">
      <div className="bh"><h2 id="colors-h">Colors</h2></div>
      <p className="small mut" style={{ marginTop: 0 }}>Changes buttons, links and highlights for you. The logo, status colors and MyAVSpace pages stay purple.</p>
      <form action={saveMyAccent} className="grid" style={{ gap: 6 }}>
        <fieldset><legend className="small"><b>Use</b></legend>
          <label className="small"><input type="radio" name="source" value="brand" defaultChecked={src === "brand"} /> MyAVSpace purple</label><br />
          <label className="small"><input type="radio" name="source" value="company" defaultChecked={src === "company"} /> My company&apos;s color{company ? ` (${company.name})` : ""}</label><br />
          <label className="small"><input type="radio" name="source" value="personal" defaultChecked={src === "personal"} /> My own color</label>
        </fieldset>
        <label className="f short">My color (#RRGGBB)<input name="color" defaultValue={mine ?? ""} pattern="#?[0-9A-Fa-f]{6}" placeholder="#1E88E5" /></label>
        <div><button className="btn sm pri">Save</button> {mine && <Swatch hex={mine} label="Your color" />}</div>
      </form>
      {company?.admin && (
        <form action={saveOrgAccent} className="inl" style={{ marginTop: 12 }} data-testid="org-accent">
          <input type="hidden" name="org" value={company.org_id} />
          <label className="f short">{company.name} color (#RRGGBB)<input name="color" defaultValue={orgColor ?? ""} pattern="#?[0-9A-Fa-f]{6}" placeholder="#1E88E5" /></label>
          <button className="btn sm">Save company color</button>
          {orgColor && <button className="btn sm" name="clear" value="1">Clear</button>}
          <Swatch hex={orgColor} label={orgColor ? "Company color" : "MyAVSpace purple"} />
        </form>)}
    </section>
  );
}
