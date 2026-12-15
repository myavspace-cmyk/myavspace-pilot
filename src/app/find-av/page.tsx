import { companyStaff } from "@/lib/company-scope";
import ReportLink from "@/app/ReportLink";
import { featureOn } from "@/lib/flags";
import ZonePicker from "@/app/ZonePicker";
import AdSlot from "@/app/AdSlot";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { SERVICES } from "@/lib/services";
import { requestQuotes } from "./actions";
import { denyInhouseTech } from "@/lib/office-guard";

type Co = { org_id: string; name: string; services: string[]; coverage: string | null; blurb: string | null; matched: number; wanted: number; covers_city: boolean };

export default async function FindAV({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => { const x = sp[k]; return Array.isArray(x) ? x[0] ?? "" : x ?? ""; };
  const needs = ([] as string[]).concat(sp.need ?? []).filter((n) => SERVICES.includes(n));
  const city = one("city"), q = one("q");
  const s = await requireUser();
  await denyInhouseTech(s);
  const isPlanner = s.memberships[0]?.orgs.kind === "planner";
  const { data } = isPlanner ? await s.supabase.rpc("av_directory", { p_needs: needs, p_city: city, p_q: q }) : { data: [] };
  const cos = (data ?? []) as Co[];
  const full = (c: Co) => c.covers_city && c.matched === c.wanted;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/find-av" title="Find AV Services">
      <div className="head"><div><h1>Find AV Services</h1><p className="sub">Tell us what your event needs, pick companies, and send them one request.</p></div></div>
      <Flash msg={one("msg")} err={one("err")} />
      <AdSlot placement="marketplace" />
      {!isPlanner ? <div className="empty">Find AV Services is for event planners. Production companies answer requests under Quote requests.</div> : <>
        <form className="box sec" action="/find-av">
          <div className="small mut" style={{ marginBottom: 6 }}>What do you need?</div>
          <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>{SERVICES.map((n) => (
            <label key={n} className="small row" style={{ gap: 4 }}><input type="checkbox" name="need" value={n} defaultChecked={needs.includes(n)} style={{ width: "auto" }} data-testid="need" />{n}</label>
          ))}</div>
          <div className="row" style={{ marginTop: 10 }}>
            <label className="f">Event location<input name="city" defaultValue={city} placeholder="e.g. Chicago, IL" data-testid="search-city" /></label>
            <label className="f">Company name (optional)<input name="q" defaultValue={q} /></label>
            <button className="btn" data-testid="search-av">Search</button>
          </div>
        </form>
        <form action={requestQuotes}>
          <input type="hidden" name="q" value={q} />
          {needs.map((n) => <input key={n} type="hidden" name="need" value={n} />)}
          <section className="box sec">
            <div className="bh"><h2>Companies</h2><span className="chip" style={{ marginLeft: "auto" }}>{cos.length}</span></div>
            {cos.length === 0 && <div className="empty">No listed companies match. Try fewer services or another city.</div>}
            <div className="list">{cos.map((c) => (
              <label key={c.org_id} className="hrow" data-testid="av-company" data-name={c.name} style={{ cursor: "pointer" }}>
                <span className="row" style={{ alignItems: "flex-start" }}>
                  <input type="checkbox" name="org" value={c.org_id} style={{ width: "auto", marginTop: 4 }} data-testid="pick-company" />
                  <span><b>{c.name}</b> <span className="small mut">· {c.coverage ?? "Service area not listed"}</span> <ReportLink type="org" id={c.org_id} />
                    <div className="small">{c.services.join(", ")}</div>
                    {c.blurb && <div className="small mut">{c.blurb}</div>}</span>
                </span>
                <span className={`chip ${full(c) ? "green" : "amber"}`} data-testid="match">{full(c) ? "Full match" : `Partial: ${c.matched}/${c.wanted} services${c.covers_city ? "" : ", outside area"}`}</span>
              </label>
            ))}</div>
          </section>
          {cos.length > 0 && (
            <section className="box form">
              <label className="f">Event name<input name="title" required maxLength={120} data-testid="brief-title" /></label>
              <label className="f">Venue<input name="venue" data-testid="brief-venue" /></label>
              <label className="f">City<input name="city" defaultValue={city} required /></label>
              {featureOn("venue_time_zones") && <ZonePicker />}
              <label className="f short">Attendees<input name="headcount" type="number" min="1" /></label>
              <label className="f">Starts<input name="start" type="date" required data-testid="brief-start" /></label>
              <label className="f">Ends<input name="end" type="date" data-testid="brief-end" /></label>
              <label className="f">Quotes due by<input name="deadline" type="date" /></label>
              <label className="f full">Note to production<textarea name="note" rows={3} maxLength={1000} placeholder="Rooms, schedule, anything they should know" data-testid="brief-note" /></label>
              <div className="full"><button className="btn pri" data-testid="send-requests">Request quotes from selected companies</button></div>
            </section>
          )}
        </form>
      </>}
    </Shell>
  );
}
