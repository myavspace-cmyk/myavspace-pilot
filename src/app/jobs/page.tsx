import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import ReportLink from "@/app/ReportLink";
import AdSlot from "@/app/AdSlot";
import { loadPeoplePro, posLabel, underName } from "@/lib/positions";
import EvalBadge from "@/app/EvalBadge";
import Shell, { Chip } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { applyJob, closeJob, saveJob, setApplicant, withdrawJob } from "./actions";

type Job = { id: string; org_id: string; title: string; job_type: string; location: string | null; pay: string | null; description: string | null; requirements: string[]; status: string; orgs: { name: string } | null;
  av_positions: { acronym: string; title: string; overview: string; qualification_note: string | null } | null };
type App = { job_id: string; status: string };
type Applicant = { user_id: string; full_name: string; role_title: string | null; city: string | null; skills: string[]; note: string | null; status: string };
const LABEL: Record<string, string> = { applied: "Applied", reviewing: "Reviewing", hired: "Hired", declined: "Not selected", withdrawn: "Withdrawn" };
const CHIPS: Record<string, string> = { applied: "sent", reviewing: "routed", hired: "approved", declined: "declined", withdrawn: "draft" };

export default async function Jobs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const m = s.memberships[0];
  const [{ data, error: jobsErr }, { data: mine, error: appsErr }] = await Promise.all([
    s.supabase.from("jobs").select("id, org_id, title, job_type, location, pay, description, requirements, status, orgs(name), av_positions(acronym, title, overview, qualification_note)").order("created_at", { ascending: false }),
    s.supabase.from("job_applications").select("job_id, status").eq("user_id", s.user.id),
  ]);
  const jobs = (data ?? []) as unknown as Job[];
  const myApps = new Map(((mine ?? []) as App[]).map((a) => [a.job_id, a.status]));
  const applicants = new Map<string, Applicant[]>();
  await Promise.all(jobs.filter((j) => m && j.org_id === m.org_id).map(async (j) => { applicants.set(j.id, ((await s.supabase.rpc("job_applicants", { p_job: j.id })).data ?? []) as Applicant[]); }));
  const pro = await loadPeoplePro(s.supabase, [...new Set([...applicants.values()].flat().map((a) => a.user_id))]);
  const [{ data: depts }, { data: dirPos }] = m?.role === "admin"
    ? await Promise.all([s.supabase.from("av_departments").select("id, name").order("display_order"),
        s.supabase.from("av_positions").select("id, department_id, acronym, title").eq("active", true).order("display_order")])
    : [{ data: [] }, { data: [] }];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/jobs" title="Jobs">
      <div className="head"><div><h1>Jobs</h1><p className="sub">Staff positions and longer-term contracts.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <AdSlot placement="gigs_jobs" />
      {m?.role === "admin" && (
        <details className="box sec"><summary style={{ cursor: "pointer" }} data-testid="new-job"><b>Post a position</b></summary>
          <form action={saveJob} className="form" style={{ marginTop: 10 }}>
            <input type="hidden" name="org" value={m.org_id} />
            <label className="f full">Title<input name="title" required maxLength={140} data-testid="job-title" /></label>
            <label className="f full">Directory position (optional)<select name="position_id" defaultValue="" data-testid="job-position">
              <option value="">Not linked</option>
              {(depts ?? []).map((d) => <optgroup key={d.id} label={d.name}>{(dirPos ?? []).filter((x) => x.department_id === d.id).map((x) => <option key={x.id} value={x.id}>{posLabel(x)}</option>)}</optgroup>)}
            </select></label>
            <label className="f">Type<select name="type"><option>Full-time staff</option><option>Part-time staff</option><option>6-month contract</option><option>Tour contract</option></select></label>
            <label className="f">Location<input name="location" placeholder="Chicago, IL" /></label>
            <label className="f">Pay<input name="pay" placeholder="$68k to $78k + benefits" /></label>
            <label className="f full">What the job is<textarea name="description" rows={2} maxLength={2000} /></label>
            <label className="f full">Requirements (one per line)<textarea name="requirements" rows={2} /></label>
            <div className="full"><button className="btn pri" data-testid="job-save">Post position</button></div>
          </form>
        </details>
      )}
      {jobsErr ? <div className="flash err" data-testid="load-error">Jobs couldn&apos;t load. Refresh to try again.</div> : jobs.length === 0 && <div className="empty">No open positions right now.</div>}
      {/* Without your applications we can't tell which jobs you already applied to, so Apply/Withdraw are held back. */}
      {!jobsErr && appsErr && <div className="flash err" data-testid="apps-error">Your applications couldn&apos;t load, so applying is paused. Refresh to try again.</div>}
      <div className="cards">{jobs.map((j) => {
        const own = m && j.org_id === m.org_id;
        const st = myApps.get(j.id);
        const apps = applicants.get(j.id) ?? [];
        return (
          <div key={j.id} className="box gig" data-testid="job" data-title={j.title}>
            <div className="row"><span className="av person-avatar-empty" aria-hidden="true"><svg className="person-silhouette" viewBox="0 0 24 24" fill="currentColor"><path d="M4 22V4h12v7h4v11h-6v-5H9v5zm3-14v2h2V8zm5 0v2h2V8zm-5 4v2h2v-2zm5 0v2h2v-2z" /></svg></span><div><b>{j.orgs?.name}</b><div className="small mut">{j.location}</div></div>
              <span className={`chip ${/full/i.test(j.job_type) ? "green" : "blue"}`} style={{ marginLeft: "auto" }}>{j.job_type}</span><ReportLink type="job" id={j.id} /></div>
            <h3 style={{ margin: "8px 0 4px" }}>{j.title}{j.status === "closed" && <span className="chip" style={{ marginLeft: 8 }}>Closed</span>}</h3>
            {j.av_positions && <details className="small req-detail" style={{ margin: "0 0 6px" }} data-testid="job-dir-position"><summary>{posLabel(j.av_positions)} · responsibilities</summary>
              <p style={{ margin: "6px 0" }}>{j.av_positions.overview}</p>{j.av_positions.qualification_note && <p className="pp-q" style={{ margin: 0 }}>{j.av_positions.qualification_note}</p>}</details>}
            {j.description && <p className="small" style={{ margin: 0 }}>{j.description}</p>}
            {j.requirements.length > 0 && <ul className="small mut" style={{ margin: "6px 0 0", paddingLeft: 18 }}>{j.requirements.map((r, i) => <li key={i}>{r}</li>)}</ul>}
            <div className="row" style={{ marginTop: 10 }}><b>{j.pay}</b><span style={{ flex: 1 }} />
              {!own && !appsErr && j.status === "open" && (!st || st === "withdrawn") && (
                <form action={applyJob} className="row"><input type="hidden" name="job" value={j.id} /><input name="note" placeholder="Short note (optional)" maxLength={1000} style={{ width: 170 }} data-testid="job-note" /><button className="btn sm pri" data-testid="apply-job">Apply</button></form>
              )}
              {!own && st && st !== "withdrawn" && <span data-testid="job-status"><Chip s={CHIPS[st]} label={LABEL[st]} /></span>}
              {!own && !appsErr && (st === "applied" || st === "reviewing") && <form action={withdrawJob}><input type="hidden" name="job" value={j.id} /><button className="btn sm" data-testid="withdraw-job">Withdraw</button></form>}
              {own && j.status === "open" && m?.role === "admin" && <form action={closeJob}><input type="hidden" name="job" value={j.id} /><button className="btn sm" data-testid="close-job">Close</button></form>}
            </div>
            {own && (
              <div className="list" style={{ marginTop: 10 }} data-testid="job-applicants">
                {apps.length === 0 && <div className="small mut">No applicants yet.</div>}
                {apps.map((a) => (
                  <div key={a.user_id} className="hrow" data-testid="job-applicant" data-name={a.full_name}>
                    <span><b>{a.full_name}</b> <EvalBadge pro={pro.get(a.user_id)} /> <span className="small mut" data-testid="under-name">· {[underName(pro.get(a.user_id), a.role_title), a.city].filter(Boolean).join(" · ")}</span>{a.note && <div className="small">&ldquo;{a.note}&rdquo;</div>}</span>
                    <span className="row"><Chip s={CHIPS[a.status]} label={LABEL[a.status]} />
                      {(a.status === "applied" || a.status === "reviewing") && (["reviewing", "hired", "declined"] as const).filter((x) => x !== a.status).map((x) => (
                        <form key={x} action={setApplicant}><input type="hidden" name="job" value={j.id} /><input type="hidden" name="user" value={a.user_id} /><input type="hidden" name="status" value={x} />
                          <button className={`btn sm ${x === "hired" ? "pri" : ""}`} data-testid={`applicant-${x}`}>{x === "reviewing" ? "Review" : x === "hired" ? "Hire" : "Decline"}</button></form>
                      ))}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}</div>
    </Shell>
  );
}
