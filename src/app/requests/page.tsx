import { readBriefsWithOptionalZone } from "@/lib/brief-zone-read";
import { companyStaff } from "@/lib/company-scope";
import Link from "next/link";
import { featureOn } from "@/lib/flags";
import ZonePicker from "@/app/ZonePicker";
import Shell, { Chip, fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { orgFinanceAccess } from "@/lib/finance-access";
import { SERVICES } from "@/lib/services";
import { answerRequest, closeBrief, saveListing, selectQuote, withdrawRequest } from "./actions";
import { denyInhouseTech } from "@/lib/office-guard";

type QR = { id: string; brief_id: string; production_org: string; note: string | null; status: string; quote_total: number | null; quote_scope: string | null;
  decline_reason: string | null; responded_at: string | null; orgs?: { name: string } | null };
type Brief = { time_zone?: string | null; id: string; title: string; venue: string | null; city: string | null; start_date: string; end_date: string; headcount: number | null; needs: string[];
  deadline: string | null; status: string; awarded_event: string | null; planner_org: string; orgs?: { name: string } | null; quote_requests?: QR[] };

const LABEL: Record<string, string> = { requested: "Quote requested", quoted: "Quote received", declined: "Declined", selected: "Selected", not_selected: "Not selected", withdrawn: "Withdrawn" };
const CHIPS: Record<string, string> = { requested: "sent", quoted: "routed", declined: "declined", selected: "approved", not_selected: "declined", withdrawn: "draft" };
const dates = (b: Brief) => fmtDate(b.start_date) + (b.end_date !== b.start_date ? ` – ${fmtDate(b.end_date)}` : "");

export default async function Requests({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  await denyInhouseTech(s);
  const m = s.memberships[0];
  const kind = m?.orgs.kind;
  const shell = (body: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/requests" title="Quote requests">
      <div className="head"><div><h1>Quote requests</h1><p className="sub">{kind === "planner" ? "Requests you sent through Find AV Services" : "Planners asking your company for a quote"}</p></div>
        {kind === "planner" && <div className="acts"><Link className="btn pri" href="/find-av">Find AV Services</Link></div>}</div>
      <Flash msg={sp.msg} err={sp.err} />
      {body}
    </Shell>
  );
  if (kind !== "planner" && kind !== "production") return shell(<div className="empty">Quote requests are between event planners and production companies.</div>);
  // Quote requests carry prices: not for in-house technicians. Fails closed.
  if (kind === "production" && !(await orgFinanceAccess(s.supabase, m.org_id)).read)
    return shell(<div className="empty" data-testid="requests-restricted">Quote requests are handled by your company&apos;s office staff.</div>);

  if (kind === "planner") {
    // D5 can be present while the creation feature flag is off. Detect the column
    // without hiding other read failures. The pre-D5 schema has no time_zone.
    const columns = "id, title, venue, city, start_date, end_date, headcount, needs, deadline, status, awarded_event, planner_org, quote_requests(id, brief_id, production_org, note, status, quote_total, quote_scope, decline_reason, responded_at, orgs(name))";
    const readBriefs = (withZone: boolean) => s.supabase.from("briefs")
      .select((withZone ? "time_zone, " : "") + columns)
      .eq("planner_org", m.org_id).order("created_at", { ascending: false });
    const { result, zoneOn } = await readBriefsWithOptionalZone(readBriefs, featureOn("venue_time_zones"));
    const { data, error } = result;
    const briefs = (data ?? []) as unknown as Brief[];
    return shell(<>
      {error && <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your requests. Refresh the page to try again.</div>}
      {!error && briefs.length === 0 && <div className="empty">No requests yet. Use <Link href="/find-av">Find AV Services</Link> to ask companies for quotes.</div>}
      {briefs.map((b) => (
        <section key={b.id} className="box sec" data-testid="brief" data-title={b.title}>
          <div className="bh"><h2>{b.title}</h2><span className="small mut">{dates(b)} · {[b.venue, b.city].filter(Boolean).join(", ")}{b.deadline ? ` · quotes due ${fmtDate(b.deadline)}` : ""}</span>
            <span style={{ marginLeft: "auto" }} data-testid="brief-status"><Chip s={b.status === "open" ? "sent" : b.status === "awarded" ? "approved" : "draft"} label={b.status === "open" ? "Open" : b.status === "awarded" ? "Company selected" : "Closed"} /></span></div>
          {b.needs.length > 0 && <p className="small mut" style={{ marginTop: 0 }}>Needs: {b.needs.join(", ")}</p>}
          <div className="list">{(b.quote_requests ?? []).sort((x, y) => (y.quote_total ? 1 : 0) - (x.quote_total ? 1 : 0)).map((r) => (
            <div key={r.id} className="hrow" data-testid="planner-request" data-co={r.orgs?.name}>
              <span><b>{r.orgs?.name ?? "Company"}</b>
                {r.status === "quoted" || r.status === "selected" ? <><span className="small"> · <b data-testid="quote-total">{money(r.quote_total ?? 0)}</b></span><div className="small mut">{r.quote_scope}</div></> : null}
                {r.status === "declined" && r.decline_reason && <div className="small mut">{r.decline_reason}</div>}</span>
              <span className="row">
                <span data-testid="request-status"><Chip s={CHIPS[r.status] ?? ""} label={LABEL[r.status]} /></span>
                {b.status === "open" && r.status === "quoted" && <form action={selectQuote} className="row" style={{ gap: 6 }}><input type="hidden" name="req" value={r.id} /><input type="hidden" name="brief" value={b.id} />{zoneOn && !b.time_zone && <ZonePicker testid="award-zone" label="Venue time zone (needed to set up the show)" />}<button className="btn sm pri" data-testid="select-quote">Select this company</button></form>}
                {b.status === "open" && (r.status === "requested" || r.status === "quoted") && <form action={withdrawRequest}><input type="hidden" name="req" value={r.id} /><button className="btn sm" data-testid="withdraw-request">Withdraw</button></form>}
              </span>
            </div>
          ))}</div>
          {b.status === "awarded" && b.awarded_event && <p style={{ marginTop: 10 }}><Link className="btn sm" href={`/events/${b.awarded_event}`} data-testid="open-awarded">Open the show</Link></p>}
          {b.status === "open" && <form action={closeBrief} style={{ marginTop: 10 }}><input type="hidden" name="brief" value={b.id} /><button className="btn sm" data-testid="close-brief">Close request without choosing</button></form>}
        </section>
      ))}
    </>);
  }

  const [{ data, error }, { data: org }] = await Promise.all([
    s.supabase.from("quote_requests").select("id, brief_id, production_org, note, status, quote_total, quote_scope, decline_reason, responded_at, briefs(id, title, venue, city, start_date, end_date, headcount, needs, deadline, status, awarded_event, planner_org, orgs(name))")
      .eq("production_org", m.org_id).order("created_at", { ascending: false }),
    s.supabase.from("orgs").select("listed, services, coverage, blurb").eq("id", m.org_id).maybeSingle(),
  ]);
  const reqs = (data ?? []) as unknown as (QR & { briefs: Brief })[];
  return shell(<>
    {error && <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load quote requests. Refresh the page to try again.</div>}
    {!error && reqs.length === 0 && <div className="empty">No quote requests yet.{org?.listed ? "" : " Turn on your directory listing below so planners can find you."}</div>}
    {reqs.map((r) => {
      const b = r.briefs;
      const open = b.status === "open" && (r.status === "requested" || r.status === "quoted");
      return (
        <section key={r.id} className="box sec" data-testid="incoming-request" data-title={b.title}>
          <div className="bh"><h2>{b.title}</h2><span className="small mut">{b.orgs?.name} · {dates(b)} · {[b.venue, b.city].filter(Boolean).join(", ")}</span>
            <span style={{ marginLeft: "auto" }} data-testid="incoming-status"><Chip s={CHIPS[r.status] ?? ""} label={r.status === "quoted" ? "Quote sent" : LABEL[r.status]} /></span></div>
          {r.note && <p className="flash small" style={{ marginTop: 0 }} data-testid="planner-note"><b>Note from the planner:</b> {r.note}</p>}
          <p className="small mut" style={{ marginTop: 0 }}>{b.needs.length ? `Needs: ${b.needs.join(", ")}` : ""}{b.headcount ? ` · ${b.headcount} attendees` : ""}{b.deadline ? ` · quotes due ${fmtDate(b.deadline)}` : ""}</p>
          {open && (
            <form action={answerRequest} className="inl">
              <input type="hidden" name="req" value={r.id} />
              <label className="f short">Quote total $<input name="total" type="number" min="1" step="0.01" defaultValue={r.quote_total ?? undefined} data-testid="qr-total" /></label>
              <label className="f" style={{ flex: 2 }}>What it covers<input name="scope" maxLength={2000} defaultValue={r.quote_scope ?? ""} placeholder="e.g. Audio, lighting and two LED walls, 3 days, crew included" data-testid="qr-scope" /></label>
              <button className="btn sm pri" data-testid="qr-send">{r.status === "quoted" ? "Update quote" : "Send quote"}</button>
            </form>
          )}
          {open && r.status === "requested" && (
            <details className="small" style={{ marginTop: 6 }}><summary style={{ cursor: "pointer", color: "var(--blue)" }} data-testid="qr-decline-toggle">Can&apos;t take it?</summary>
              <form action={answerRequest} className="inl"><input type="hidden" name="req" value={r.id} /><input type="hidden" name="decline" value="1" />
                <label className="f">Reason (optional)<input name="reason" maxLength={400} /></label><button className="btn sm" data-testid="qr-decline">Decline request</button></form></details>
          )}
          {r.status === "selected" && b.awarded_event && <p><Link className="btn sm" href={`/events/${b.awarded_event}`} data-testid="open-awarded">Open the show</Link></p>}
        </section>
      );
    })}
    {m.role === "admin" && (
      <form action={saveListing} className="box form" style={{ marginTop: 16 }}>
        <input type="hidden" name="org" value={m.org_id} />
        <h2 className="full" style={{ margin: 0 }}>Directory listing</h2>
        <label className="full row small" style={{ gap: 8 }}><input type="checkbox" name="listed" defaultChecked={!!org?.listed} style={{ width: "auto" }} data-testid="listed" />List {m.orgs.name} in Find AV Services so planners can request quotes</label>
        <div className="full row small" style={{ flexWrap: "wrap", gap: 10 }}>{SERVICES.map((n) => (
          <label key={n} className="row" style={{ gap: 4 }}><input type="checkbox" name="service" value={n} defaultChecked={(org?.services ?? []).includes(n)} style={{ width: "auto" }} />{n}</label>
        ))}</div>
        <label className="f">Service area<input name="coverage" defaultValue={org?.coverage ?? ""} placeholder="e.g. Chicago, Milwaukee" /></label>
        <label className="f full">About your company<textarea name="blurb" rows={2} maxLength={600} defaultValue={org?.blurb ?? ""} /></label>
        <div className="full"><button className="btn" data-testid="save-listing">Save listing</button></div>
      </form>
    )}
  </>);
}
