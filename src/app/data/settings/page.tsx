import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { money } from "@/lib/job-costing";
import { jobAction } from "../actions";
import { jobSession } from "../org";

// Each company decides its own overtime rule and who approves (owner decisions, Issue #12). Admins change them;
// approvers set pay rates. Every change is kept in the change history.
type Settings = { ot1_after: number | null; ot1_mult: number; ot2_after: number | null; ot2_mult: number | null; approver_mode: string; is_admin: boolean;
  approvers: { user_id: string; name: string | null }[]; members: { user_id: string; name: string | null; role: string }[];
  rates: { id: string; position: string; hourly: number | null; day: number | null; min: number | null }[] };

export default async function JobSettings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { s, org } = await jobSession(); const sp = await searchParams;
  const { data, error } = org ? await s.supabase.rpc("job_settings_get", { p_org: org }) : { data: null, error: { message: "no org" } };
  const shell = (b: React.ReactNode) => <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/data" title="Job costing settings">{b}</Shell>;
  if (error || !data) return shell(<div className="empty">Job costing is for your company&apos;s admins and the approvers they choose.</div>);
  const x = data as Settings;
  const h = (op: string) => <><input type="hidden" name="op" value={op} /><input type="hidden" name="org" value={org!} /><input type="hidden" name="back" value="settings" /></>;
  const listed = new Set(x.approvers.map((a) => a.user_id));
  return shell(<>
    <div className="head"><div><p className="small"><Link href="/data">← Job costing</Link></p><h1>Overtime, approvers &amp; pay rates</h1>
      <p className="sub">These decide how crew pay is costed and who prices add-ons. Changes apply to every show&apos;s numbers right away.</p></div></div>
    <Flash msg={sp.msg} err={sp.err} />

    <section className="box"><h2>Overtime rule</h2>
      {x.is_admin ? <form action={jobAction} className="inl">{h("settings")}
        <label className="f short">Overtime after (hours)<input name="ot1_after" type="number" min="1" max="24" step="0.5" defaultValue={x.ot1_after ?? ""} placeholder="none" data-testid="jc-ot1" /></label>
        <label className="f short">Paid at (×)<input name="ot1_mult" type="number" min="1" max="3" step="0.05" defaultValue={x.ot1_mult} /></label>
        <label className="f short">Second tier after<input name="ot2_after" type="number" min="1" max="24" step="0.5" defaultValue={x.ot2_after ?? ""} placeholder="none" /></label>
        <label className="f short">Paid at (×)<input name="ot2_mult" type="number" min="1" max="4" step="0.05" defaultValue={x.ot2_mult ?? ""} /></label>
        <label className="f">Who approves add-ons and sees costs<select name="mode" defaultValue={x.approver_mode}>
          <option value="admins">Company admins only</option><option value="admins_and_listed">Admins and the members listed below</option></select></label>
        <button className="btn pri sm" data-testid="jc-save-settings">Save</button></form>
      : <p>{x.ot1_after == null ? "No overtime." : `Overtime after ${x.ot1_after} h at ${x.ot1_mult}×`}{x.ot2_after != null ? `, then after ${x.ot2_after} h at ${x.ot2_mult}×` : ""}. Only company admins change this.</p>}
      <p className="small mut">Leave “Overtime after” empty for no overtime. A day rate covers hours up to the first threshold; overtime on a day rate is paid at the day rate ÷ that threshold, per hour.</p>
    </section>

    {x.is_admin && x.approver_mode === "admins_and_listed" && <section className="box"><h2>Listed approvers</h2>
      <table className="stack"><tbody>{x.members.filter((m) => m.role !== "admin").map((m) => <tr key={m.user_id}><td>{m.name ?? "Member"}</td><td>
        <form action={jobAction}>{h("approver")}<input type="hidden" name="user" value={m.user_id} /><input type="hidden" name="on" value={listed.has(m.user_id) ? "0" : "1"} />
          <button className="btn sm">{listed.has(m.user_id) ? "Remove approver" : "Make approver"}</button></form></td></tr>)}</tbody></table>
      <p className="small mut">Admins always approve. Listed approvers can see costs and price add-ons, but can&apos;t change these settings.</p></section>}

    <section className="box" id="rates"><h2>Pay rates (what you pay your crew)</h2>
      {x.rates.length > 0 && <table className="stack"><thead><tr><th>Position</th><th className="num">Hourly</th><th className="num">Day</th><th className="num">Minimum</th><th></th></tr></thead><tbody>
        {x.rates.map((r) => <tr key={r.id}><td data-l="Position"><b>{r.position}</b></td><td data-l="Hourly" className="num">{money(r.hourly)}</td><td data-l="Day" className="num">{money(r.day)}</td>
          <td data-l="Minimum" className="num">{r.min ? `${r.min} h` : "—"}</td>
          <td><form action={jobAction}>{h("rate_remove")}<input type="hidden" name="id" value={r.id} /><button className="btn sm ghost">Remove</button></form></td></tr>)}</tbody></table>}
      <form action={jobAction} className="inl">{h("rate")}
        <label className="f">Position<input name="position" required maxLength={120} placeholder="Same name as on the crew request, e.g. A1" data-testid="jc-rate-pos" /></label>
        <label className="f short">Hourly<input name="hourly" type="number" min="0" step="0.01" /></label>
        <label className="f short">Day<input name="day" type="number" min="0" step="0.01" /></label>
        <label className="f short">Min hours<input name="min" type="number" min="0" max="24" step="0.5" /></label>
        <button className="btn sm pri" data-testid="jc-rate-save">Add rate</button></form>
      <p className="small mut">Rates are private to your company&apos;s approvers. Crew never see them.</p>
    </section>
  </>);
}
