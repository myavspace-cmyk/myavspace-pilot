import { loadPersonPhotos } from "@/lib/person-photos";
import { companyStaff } from "@/lib/company-scope";
import ReportLink from "@/app/ReportLink";
import AdSlot from "@/app/AdSlot";
import { loadPeoplePro, underName } from "@/lib/positions";
import EvalBadge from "@/app/EvalBadge";
import GigReqs, { type GigReq } from "./GigReqs";
import Link from "next/link";
import Shell, { Avatar, Chip, fmtDate, fmtTime, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { showFreelancerHome } from "@/lib/freelancer-home";
import "@/app/fx.css";
import { applyGig, closeGig, selectApplicant, withdrawGig } from "./actions";

type OpenGig = { gig_id: string; event_name: string; venue: string | null; city: string | null; position: string; work_date: string; call_time: string | null;
  hours: number; rate: number; notes: string | null; labor_name: string; my_status: string | null };
type App = { user_id: string; note: string | null; status: string; created_at: string };
type LaborGig = { id: string; rate: number; notes: string | null; status: string; event_id: string;
  staffing_requests: { position: string; work_date: string; call_time: string | null; hours: number } | null; events: { name: string } | null; gig_applications: App[] };

const APP_LABEL: Record<string, string> = { applied: "Applied", selected: "Selected", not_selected: "Not selected", withdrawn: "Withdrawn" };
const APP_CHIP: Record<string, string> = { applied: "sent", selected: "confirmed", not_selected: "declined", withdrawn: "draft" };

export default async function Gigs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const m = s.memberships[0];
  const isLabor = m?.orgs.kind === "labor";
  const shell = (body: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/gigs" title="Gigs">
      <div className={showFreelancerHome(s) ? "fx" : undefined}>
      <div className="head"><div><h1>Gigs</h1><p className="sub">{isLabor ? `Open spots ${m.orgs.name} posted for freelancers` : "Open spots labor companies need filled"}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <AdSlot placement="gigs_jobs" />
      {body}
      </div>
    </Shell>
  );

  if (m && !isLabor) return shell(<div className="empty">Gigs are posted by labor companies and answered by freelancers. Staffing for your shows is on each show page.</div>);

  if (!m) {
    const { data, error: gigsError } = await s.supabase.rpc("open_gigs");
    if (gigsError) return shell(<div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load gigs or your applications. Refresh the page to try again.</div>);
    const gigs = (data ?? []) as OpenGig[];
    const reqMap = await gigReqs(s.supabase, gigs.map((g) => g.gig_id));
    const open = gigs.filter((g) => !g.my_status || g.my_status === "withdrawn");
    const mine = gigs.filter((g) => g.my_status && g.my_status !== "withdrawn");
    return shell(<>
      <section className="box">
        <div className="bh"><h2>Open gigs</h2><span className="chip" style={{ marginLeft: "auto" }}>{open.length}</span></div>
        {open.length === 0 && <div className="empty">No open gigs right now. You&apos;ll get a notice when your applications move.</div>}
        <div className="list">{open.map((g) => (
          <div key={g.gig_id} className="req" data-testid="open-gig" data-gig={g.gig_id}>
            <div className="row"><b>{g.position}</b><span className="small mut">{g.event_name} · {[g.venue, g.city].filter(Boolean).join(", ")}</span>
              <span style={{ marginLeft: "auto" }}><b data-testid="gig-rate-shown">{money(g.rate)}/h</b></span><ReportLink type="gig" id={g.gig_id} /></div>
            <div className="small mut">{fmtDate(g.work_date)} · call {fmtTime(g.call_time)} · {g.hours} h · posted by {g.labor_name}</div>
            {g.notes && <p className="small" style={{ margin: "4px 0 0" }}>{g.notes}</p>}
            <GigReqs r={reqMap.get(g.gig_id)} />
            <form action={applyGig} className="inl">
              <input type="hidden" name="gig" value={g.gig_id} />
              <label className="f">Note to the labor company<input name="note" maxLength={400} placeholder="e.g. I've mixed this room before" data-testid="apply-note" /></label>
              <button className="btn sm pri" data-testid="apply-gig">Apply</button>
            </form>
          </div>
        ))}</div>
      </section>
      <section className="box" style={{ marginTop: 16 }}>
        <div className="bh"><h2>My applications</h2></div>
        {mine.length === 0 && <div className="empty">You haven&apos;t applied to anything yet.</div>}
        <div className="list">{mine.map((g) => (
          <div key={g.gig_id} className="hrow" data-testid="my-application" data-gig={g.gig_id}>
            <span><b>{g.position}</b> <span className="small mut">· {g.event_name} · {fmtDate(g.work_date)} · {money(g.rate)}/h</span></span>
            <span className="row">
              <span data-testid="application-status"><Chip s={APP_CHIP[g.my_status!] ?? ""} label={APP_LABEL[g.my_status!]} /></span>
              {g.my_status === "applied" && <form action={withdrawGig}><input type="hidden" name="gig" value={g.gig_id} /><button className="btn sm" data-testid="withdraw-gig">Withdraw</button></form>}
              {g.my_status === "selected" && <Link className="btn sm pri" href="/schedule?v=agenda">Answer the offer</Link>}
            </span>
          </div>
        ))}</div>
      </section>
    </>);
  }

  const { data, error: laborGigsErr } = await s.supabase.from("gigs")
    .select("id, rate, notes, status, event_id, staffing_requests(position, work_date, call_time, hours), events(name), gig_applications(user_id, note, status, created_at)")
    .eq("labor_org", m.org_id).order("created_at", { ascending: false });
  if (laborGigsErr) return shell(<div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your gigs. Refresh the page to try again.</div>);
  const gigs = (data ?? []) as unknown as LaborGig[];
  const reqMap = await gigReqs(s.supabase, gigs.map((g) => g.id));
  const ids = [...new Set(gigs.flatMap((g) => g.gig_applications.map((a) => a.user_id)))];
  const { data: profs } = ids.length ? await s.supabase.from("profiles").select("id, full_name, role_title, city, skills").in("id", ids) : { data: [] };
  const prof = new Map((profs ?? []).map((p) => [p.id, p as { id: string; full_name: string; role_title: string | null; city: string | null; skills: string[] }]));
  const pro = await loadPeoplePro(s.supabase, ids);
  const photos = await loadPersonPhotos(s.supabase, ids);

  return shell(<>
    {gigs.length === 0 && <div className="empty">No gigs posted yet. On a show page, open a routed position and choose &ldquo;Post as an open gig&rdquo;.</div>}
    {gigs.map((g) => {
      const r = g.staffing_requests;
      const apps = [...g.gig_applications].sort((a, b) => a.created_at.localeCompare(b.created_at));
      return (
        <section key={g.id} className="box" style={{ marginBottom: 16 }} data-testid="labor-gig" data-gig={g.id}>
          <div className="bh"><h2>{r?.position}</h2>
            <span className="small mut"><Link href={`/events/${g.event_id}`}>{g.events?.name}</Link> · {r ? `${fmtDate(r.work_date)} · call ${fmtTime(r.call_time)} · ${r.hours} h` : ""} · {money(g.rate)}/h</span>
            <span style={{ marginLeft: "auto" }} data-testid="labor-gig-status"><Chip s={g.status === "open" ? "routed" : g.status === "filled" ? "filled" : "draft"} label={g.status} /></span></div>
          {g.notes && <p className="small mut" style={{ marginTop: 0 }}>{g.notes}</p>}
          <GigReqs r={reqMap.get(g.id)} />
          {apps.length === 0 && <div className="empty">No applicants yet.</div>}
          <div className="list">{apps.map((a) => {
            const p = prof.get(a.user_id);
            return (
              <div key={a.user_id} className="hrow" data-testid="applicant" data-name={p?.full_name}>
                <span className="row"><Avatar name={p?.full_name ?? "?"} photo={photos.get(a.user_id)} /><span><b>{p?.full_name ?? "Freelancer"}</b> <EvalBadge pro={pro.get(a.user_id)} />
                  <span className="small mut" data-testid="under-name"> · {[underName(pro.get(a.user_id), p?.role_title), p?.city].filter(Boolean).join(" · ")}</span>
                  {p?.skills?.length ? <div className="small mut">{p.skills.join(", ")}</div> : null}
                  {a.note && <div className="small">&ldquo;{a.note}&rdquo;</div>}</span></span>
                <span className="row">
                  <span data-testid="applicant-status"><Chip s={APP_CHIP[a.status] ?? ""} label={APP_LABEL[a.status]} /></span>
                  {g.status === "open" && a.status === "applied" && (
                    <form action={selectApplicant}><input type="hidden" name="gig" value={g.id} /><input type="hidden" name="user" value={a.user_id} />
                      <button className="btn sm pri" data-testid="select-applicant">Select &amp; send offer</button></form>
                  )}
                </span>
              </div>
            );
          })}</div>
          {g.status === "open" && <form action={closeGig} style={{ marginTop: 10 }}><input type="hidden" name="gig" value={g.id} /><button className="btn sm" data-testid="close-gig">Close gig</button></form>}
        </section>
      );
    })}
  </>);
}

async function gigReqs(sb: Awaited<ReturnType<typeof requireUser>>["supabase"], ids: string[]) {
  if (!ids.length) return new Map<string, GigReq>();
  const { data } = await sb.rpc("gig_requirements", { p_gigs: ids });
  return new Map(((data ?? []) as GigReq[]).map((r) => [r.gig_id, r]));
}
