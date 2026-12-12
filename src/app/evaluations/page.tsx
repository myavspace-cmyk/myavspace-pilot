import { companyStaff } from "@/lib/company-scope";
import Link from "next/link";
import Shell, { money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { saveOffer, toggleCheck, updateEvaluation } from "./actions";
import { denyInhouseTech } from "@/lib/office-guard";

type Req = { id: string; tech_name: string; tech_email: string | null; tech_phone: string | null; tech_city: string | null; acronym: string; position_title: string;
  fee: number; status: string; scheduled_at: string | null; location: string | null; company_note: string | null; tech_note: string | null; paid: boolean; created_at: string };
type Offer = { position_id: string; fee: number; location: string | null; note: string | null; active: boolean };
type QP = { position_id: string; acronym: string; title: string };

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
const LABEL: Record<string, [string, string]> = { requested: ["New request", "amber"], scheduled: ["Scheduled", "blue"], passed: ["Passed", "green"],
  failed: ["Not a pass", "red"], declined: ["Declined", ""], cancelled: ["Cancelled by tech", ""] };

export default async function Evaluations({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  await denyInhouseTech(s);
  const m = s.memberships.find((x) => x.orgs.kind === "production");
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/evaluations" title="Evaluations">
      <div className="head"><div><h1>Evaluations</h1><p className="sub">Test techs hands-on for a fee. Techs who pass show as <span className="chip purple">Evaluated</span> to every company.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {c}
    </Shell>);
  if (!m) return shell(<div className="empty">Only production companies offer evaluations.</div>);
  const admin = m.role === "admin";
  const [{ data: reqs }, { data: offers }, { data: qp }] = await Promise.all([
    s.supabase.rpc("org_evaluations", { p_org: m.org_id }),
    s.supabase.from("evaluation_offers").select("position_id, fee, location, note, active").eq("org_id", m.org_id),
    s.supabase.rpc("quiz_overview"),
  ]);
  const list = (reqs ?? []) as Req[];
  const positions = (qp ?? []) as QP[];
  // Hands-on checklists (set by MyAVSpace admins) and what has been ticked on each open evaluation.
  const posIds = [...new Set(positions.map((p) => p.position_id))];
  const [{ data: rq }, { data: ck }] = await Promise.all([
    posIds.length ? s.supabase.from("evaluation_requirements").select("id, position_id, text, required").in("position_id", posIds).is("removed_at", null).order("sort") : Promise.resolve({ data: [] }),
    list.length ? s.supabase.from("evaluation_checks").select("request_id, requirement_id, checked").in("request_id", list.map((r) => r.id)) : Promise.resolve({ data: [] }),
  ]);
  const reqsByAcr = new Map<string, { id: string; text: string; required: boolean }[]>();
  for (const r of (rq ?? []) as { id: string; position_id: string; text: string; required: boolean }[]) {
    const acr = positions.find((p) => p.position_id === r.position_id)?.acronym; if (!acr) continue;
    reqsByAcr.set(acr, [...(reqsByAcr.get(acr) ?? []), r]);
  }
  const ticked = new Set(((ck ?? []) as { request_id: string; requirement_id: string; checked: boolean }[]).filter((c) => c.checked).map((c) => `${c.request_id}:${c.requirement_id}`));
  const mine = new Map(((offers ?? []) as Offer[]).map((o) => [o.position_id, o]));
  const open = list.filter((r) => r.status === "requested" || r.status === "scheduled");
  const closed = list.filter((r) => !(r.status === "requested" || r.status === "scheduled"));
  const unpaid = list.filter((r) => !r.paid && (r.status === "scheduled" || r.status === "passed" || r.status === "failed"));

  const Row = ({ r }: { r: Req }) => (
    <div className="box gig" data-testid="eval-row" data-status={r.status} style={{ marginBottom: 10 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span><b>{r.tech_name}</b> · {r.acronym} · {money(r.fee)} {r.paid ? <span className="chip green">Paid</span> : <span className="chip amber">Unpaid</span>}</span>
        <span className={`chip ${LABEL[r.status]?.[1] ?? ""}`}>{LABEL[r.status]?.[0] ?? r.status}</span></div>
      <div className="small mut" style={{ marginTop: 4 }}>{[r.tech_city, r.tech_phone && <a key="p" href={`tel:${r.tech_phone}`}>{r.tech_phone}</a>, r.tech_email && <a key="e" href={`mailto:${r.tech_email}`}>{r.tech_email}</a>]
        .filter(Boolean).map((x, i) => <span key={i}>{i > 0 ? " · " : ""}{x}</span>)}</div>
      {r.tech_note && <div className="small" style={{ marginTop: 4 }}>Tech: &ldquo;{r.tech_note}&rdquo;</div>}
      {r.scheduled_at && <div className="small" style={{ marginTop: 4 }}><b>{when(r.scheduled_at)}</b>{r.location ? ` · ${r.location}` : ""}</div>}
      {r.company_note && <div className="small mut" style={{ marginTop: 2 }}>Your note: {r.company_note}</div>}
      {admin && (r.status === "requested" || r.status === "scheduled") && (
        <div style={{ marginTop: 10 }}>
          <details open={r.status === "requested"}><summary className="small" style={{ cursor: "pointer" }}>{r.status === "requested" ? "Schedule it" : "Reschedule"}</summary>
            <form action={updateEvaluation} className="form" style={{ marginTop: 8 }}>
              <input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="schedule" />
              <label className="f">Date and time (ET)<input name="when" type="datetime-local" required data-testid="eval-when" /></label>
              <label className="f">Where<input name="location" defaultValue={r.location ?? mine.get(positions.find((p) => p.acronym === r.acronym)?.position_id ?? "")?.location ?? ""} maxLength={200} /></label>
              <label className="f full">Note to the tech<input name="note" maxLength={600} placeholder="What to bring, who to ask for" /></label>
              <button className="btn pri sm" data-testid="eval-schedule">{r.status === "requested" ? "Schedule" : "Update"}</button>
            </form></details>
          <div className="row" style={{ gap: 6, marginTop: 8 }}>
            <form action={updateEvaluation}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value={r.paid ? "unpaid" : "paid"} />
              <button className="btn sm" data-testid="eval-paid">{r.paid ? "Mark unpaid" : `Mark ${money(r.fee)} paid`}</button></form>
            {r.status === "requested" && <form action={updateEvaluation}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="decline" />
              <button className="btn sm" data-testid="eval-decline">Decline</button></form>}
          </div>
          {r.status === "scheduled" && (reqsByAcr.get(r.acronym) ?? []).length > 0 && (
            <div className="eval-check" data-testid="eval-checklist">
              <div className="small" style={{ fontWeight: 600, marginBottom: 4 }}>Hands-on checklist ({(reqsByAcr.get(r.acronym) ?? []).filter((q) => ticked.has(`${r.id}:${q.id}`)).length} of {(reqsByAcr.get(r.acronym) ?? []).length} done)</div>
              {(reqsByAcr.get(r.acronym) ?? []).map((q) => { const on = ticked.has(`${r.id}:${q.id}`); return (
                <form key={q.id} action={toggleCheck} className="eval-check-row">
                  <input type="hidden" name="request" value={r.id} /><input type="hidden" name="requirement" value={q.id} /><input type="hidden" name="on" value={on ? "0" : "1"} />
                  <button className={`eval-tick${on ? " on" : ""}`} aria-pressed={on} aria-label={`${on ? "Untick" : "Tick"}: ${q.text}`}>{on ? "✓" : ""}</button>
                  <span className="small">{q.text}{!q.required && <span className="mut"> (optional)</span>}</span>
                </form>); })}
            </div>)}
          {r.status === "scheduled" && (
            <form action={updateEvaluation} className="row" style={{ gap: 6, marginTop: 8 }}>
              <input type="hidden" name="id" value={r.id} />
              <input name="note" placeholder="Result note (optional)" maxLength={600} style={{ flex: "1 1 200px", minWidth: 0 }} />
              <button className="btn sm pri" name="action" value="pass" data-testid="eval-pass">Passed</button>
              <button className="btn sm" name="action" value="fail" data-testid="eval-fail">Not a pass</button>
            </form>)}
        </div>)}
      {admin && !r.paid && (r.status === "passed" || r.status === "failed") && (
        <form action={updateEvaluation} style={{ marginTop: 8 }}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="paid" />
          <button className="btn sm">Mark {money(r.fee)} paid</button></form>)}
    </div>);

  return shell(<>
    <section className="sec" data-testid="eval-open">
      <div className="bh"><h2>Requests</h2><span className="chip">{open.length} open</span>{unpaid.length > 0 && <span className="chip amber">{unpaid.length} unpaid</span>}</div>
      {open.length === 0 ? <div className="empty">No open requests. Techs who passed a quiz can ask you once you offer that position below.</div> : open.map((r) => <Row key={r.id} r={r} />)}
    </section>

    <section className="box sec" data-testid="eval-offer-settings">
      <div className="bh"><h2>What you evaluate</h2></div>
      <p className="small mut" style={{ margin: "0 0 10px" }}>Turn on the positions you test and set your fee. Techs pay you directly until card payments are switched on. Only techs who passed that position&apos;s online quiz can ask.</p>
      {positions.map((p) => { const o = mine.get(p.position_id); return (
        <form key={p.position_id} action={saveOffer} className="ev-offer" data-testid="eval-offer-form" data-acronym={p.acronym}>
          <input type="hidden" name="org" value={m.org_id} /><input type="hidden" name="position" value={p.position_id} />
          <div className="row" style={{ justifyContent: "space-between" }}><span><b>{p.acronym}</b> · {p.title}</span>
            {o?.active ? <span className="chip purple">Offered · {money(o.fee)}</span> : <span className="chip">Not offered</span>}</div>
          {admin ? (
            <div className="form" style={{ marginTop: 8 }}>
              <label className="f short">Fee $<input name="fee" type="number" min="0" max="5000" step="1" defaultValue={o?.fee ?? 75} required /></label>
              <label className="f">Where<input name="location" defaultValue={o?.location ?? ""} maxLength={200} placeholder="Shop address or venue" /></label>
              <label className="f full">Note for techs<input name="note" defaultValue={o?.note ?? ""} maxLength={600} placeholder="How long it takes, what to bring" /></label>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn sm pri" name="active" value="1" data-testid="eval-offer-save">{o?.active ? "Save" : "Offer this"}</button>
                {o?.active && <button className="btn sm" name="active" value="0">Stop offering</button>}</div>
            </div>) : null}
        </form>); })}
      {!admin && <p className="small mut">Only your company admin can change these.</p>}
    </section>

    {closed.length > 0 && (
      <section className="sec">
        <div className="bh"><h2>Past evaluations</h2></div>
        {closed.slice(0, 30).map((r) => <Row key={r.id} r={r} />)}
      </section>)}
    <p className="small mut"><Link href="/quiz">See the techs&apos; quiz page</Link></p>
  </>);
}
