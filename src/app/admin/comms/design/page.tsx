import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { decodeDesign, isDesignBody } from "@/lib/marketing-design";
import MarketingDesignEditor, { type SavedColours } from "../MarketingDesignEditor";
import { duplicateTemplate, saveTemplate } from "../actions";
import { previewContext } from "@/lib/marketing-preview";

type Template = { id: string; name: string; subject: string; body: string | null; link_url: string | null; link_label: string | null; archived: boolean };
export default async function DesignPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const [{ data, error }, ctx] = await Promise.all([s.supabase.rpc("admin_comms"), previewContext(s.supabase)]);
  const templates = ((data ?? {}) as { templates?: Template[] }).templates ?? [];
  const t = sp.template ? templates.find((x) => x.id === sp.template && isDesignBody(x.body ?? "")) : undefined;
  // Brand presets from other saved designed templates (their colours only).
  const fromTemplates: SavedColours[] = templates.filter((x) => x.id !== t?.id && !x.archived).flatMap((x) => {
    const d = decodeDesign(x.body ?? ""); return d ? [{ id: x.id, name: x.name, accent: d.accent, header: d.header, background: d.background, text: d.text }] : [];
  });
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/comms" title="Marketing template designer">
    <div className="head"><div><h1>Marketing template designer</h1><p className="sub">Create reusable branded newsletters and campaign emails.</p></div>
      <Link className="btn sm" href="/admin/comms">Communications</Link></div>
    <Flash msg={sp.msg} err={sp.err} />
    {error ? <div className="empty">Your admin role doesn’t include communications.</div> : sp.template && !t ? <div className="empty">Designed template not found.</div> : <>
      {process.env.MARKETING_DESIGN_READY !== "true" && <p className="flash">Designs can be saved as drafts. Testing and sending require the updated email worker and the marketing design readiness setting.</p>}
      <form action={saveTemplate} className="form">
        {t && <input type="hidden" name="id" value={t.id} />}
        <input type="hidden" name="category" value="marketing" /><input type="hidden" name="channels" value="email" />
        <label className="f full">Template name<input name="name" required minLength={2} maxLength={80} defaultValue={t?.name ?? ""} placeholder="MyAVSpace Weekly" /></label>
        {t && <label className="small"><input type="checkbox" name="archived" value="1" defaultChecked={t.archived} /> Archived</label>}
        <MarketingDesignEditor body={t?.body} subject={t?.subject ?? ""} link={t?.link_url ?? "/messages"} button={t?.link_label ?? "Open MyAVSpace"} ctx={ctx} fromTemplates={fromTemplates} />
        <div className="full"><button className="btn pri" type="submit">Save template</button>
          {t && <button className="btn" formAction={duplicateTemplate} formNoValidate data-testid="design-duplicate" style={{ marginLeft: 8 }}>Duplicate</button>}
          <p className="small mut">After saving, choose Use it in Communications to create a campaign draft and send yourself a test.</p></div>
      </form>
    </>}
  </Shell>;
}
