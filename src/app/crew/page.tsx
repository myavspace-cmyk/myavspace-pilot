import { loadPersonPhotos } from "@/lib/person-photos";
import { companyStaff } from "@/lib/company-scope";
import Link from "next/link";
import EvalBadge from "@/app/EvalBadge";
import Shell, { Avatar, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { saveTerms } from "./actions";
import { LEVEL_LABEL, LEVEL_RANK, loadPeoplePro, posLabel, underName, type PersonPro } from "@/lib/positions";
import { denyInhouseTech } from "@/lib/office-guard";

// Expanded roster details: every qualified position with its self-reported level and years.
function Quals({ pro, hit }: { pro: PersonPro | undefined; hit?: string }) {
  if (!pro || !pro.positions.length) return null;
  const others = pro.positions.filter((x) => !x.is_preferred);
  return (
    <details className="small" style={{ marginTop: 8 }} data-testid="quals" open={!!hit && hit !== pro.preferred?.position_id}>
      <summary className="mut" style={{ cursor: "pointer" }}>{pro.positions.length} qualified position{pro.positions.length === 1 ? "" : "s"}{others.length ? ` · also ${others.slice(0, 4).map((x) => x.acronym).join(", ")}${others.length > 4 ? "…" : ""}` : ""}</summary>
      <div className="row" style={{ gap: 4, marginTop: 6, flexWrap: "wrap" }}>{pro.positions.map((x) => (
        <span key={x.position_id} className={`chip${x.position_id === hit ? " blue" : ""}`} title={`${x.title} · ${x.department}`} data-testid="qual-chip">
          {x.is_preferred ? "★ " : ""}{x.acronym}{x.level ? ` · ${LEVEL_LABEL[x.level]}` : ""}{x.years != null ? ` · ${x.years} yr` : ""}</span>
      ))}</div>
      {pro.skills.length > 0 && <div className="mut" style={{ marginTop: 6 }}>Specializations: {pro.skills.map((k) => k.name).join(", ")}</div>}
      {pro.certs.length > 0 && <div className="mut" style={{ marginTop: 4 }}>Certifications: {pro.certs.map((c) => `${c.name} (${c.status === "verified" ? "verified" : c.status === "rejected" ? "not accepted" : "self-reported"})`).join(", ")}</div>}
      <div className="mut" style={{ marginTop: 4 }}>Levels and years are self-reported.</div>
    </details>
  );
}

type Crew = { user_id: string; full_name: string; email: string; phone: string | null; role_title: string | null; city: string | null; skills: string[];
  bio: string | null; default_rate: number | null; rate_unit: string; notes: string | null; upcoming: number; confirmed_total: number };

export default async function CrewPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  await denyInhouseTech(s);
  const m = s.memberships[0];
  if (!m) return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/crew" title="Crew">
      <div className="empty">Crew lists belong to companies. Your own details are on your <Link href="/profile">profile</Link>.</div>
    </Shell>
  );
  const isLab = m.orgs.kind === "labor";
  const isAdmin = m.role === "admin";
  const title = isLab ? "Crew Roster" : "Staff Roster";
  const q = (sp.q ?? "").trim().toLowerCase();

  const { data: staffRows, error: staffErr } = await s.supabase.from("memberships").select("user_id, role").eq("org_id", m.org_id);
  const ids = (staffRows ?? []).map((r) => r.user_id);
  const { data: staffProfiles } = ids.length ? await s.supabase.from("profiles").select("id, full_name, email, phone, role_title").in("id", ids).order("full_name") : { data: [] };
  const crewQ = isLab ? await s.supabase.rpc("labor_crew", { p_labor_org: m.org_id }) : { data: [], error: null };
  const crewErr = !!crewQ.error;
  const crew = (crewQ.data ?? []) as Crew[];
  const staffList = (staffProfiles ?? []) as { id: string; full_name: string; email: string; phone: string | null; role_title: string | null }[];
  const allIds = [...new Set([...crew.map((c) => c.user_id), ...staffList.map((p) => p.id)])];
  const pro = await loadPeoplePro(s.supabase, allIds);
  const photos = await loadPersonPhotos(s.supabase, allIds);

  // Filters (GET). Position matches any qualified position, not only the preferred one.
  const f = { dept: sp.dept ?? "", pos: sp.pos ?? "", pref: sp.pref ?? "", level: sp.level ?? "", years: sp.years ?? "", skill: sp.skill ?? "", cert: sp.cert ?? "", city: (sp.city ?? "").trim().toLowerCase(), avail: sp.avail ?? "" };
  const filtering = Object.values(f).some(Boolean) || !!q;
  const held = [...pro.values()].flatMap((x) => x.positions);
  const deptOpts = [...new Map(held.map((x) => [x.department_id, x.department])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const posOpts = [...new Map(held.filter((x) => !f.dept || x.department_id === f.dept).map((x) => [x.position_id, x])).values()].sort((a, b) => a.department.localeCompare(b.department) || a.acronym.localeCompare(b.acronym));
  const prefOpts = [...new Map([...pro.values()].flatMap((x) => (x.preferred ? [x.preferred] : [])).map((x) => [x.position_id, x])).values()].sort((a, b) => a.acronym.localeCompare(b.acronym));
  const skillOpts = [...new Map([...pro.values()].flatMap((x) => x.skills).map((k) => [k.id, k.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const certOpts = [...new Set([...pro.values()].flatMap((x) => x.certs.filter((c) => c.status !== "rejected").map((c) => c.name)))].sort();
  let busy = new Set<string>();
  if (f.avail && allIds.length) {
    const { data: offs } = await s.supabase.from("offers").select("freelancer_id, staffing_requests!inner(work_date)").in("freelancer_id", allIds).eq("status", "confirmed").eq("staffing_requests.work_date", f.avail);
    busy = new Set((offs ?? []).map((o) => o.freelancer_id as string));
  }
  const keep = (id: string, base: string[]) => {
    const x = pro.get(id); const ps = x?.positions ?? [];
    const scoped = ps.filter((p) => (!f.dept || p.department_id === f.dept) && (!f.pos || p.position_id === f.pos));
    if ((f.dept || f.pos) && !scoped.length) return false;
    const lvlPool = f.pos || f.dept ? scoped : ps;
    if (f.level && !lvlPool.some((p) => p.level && LEVEL_RANK[p.level] >= LEVEL_RANK[f.level])) return false;
    if (f.years && !lvlPool.some((p) => p.years != null && p.years >= Number(f.years))) return false;
    if (f.pref && x?.preferred?.position_id !== f.pref) return false;
    if (f.skill && !x?.skills.some((k) => k.id === f.skill)) return false;
    if (f.cert && !x?.certs.some((c) => c.name === f.cert && c.status !== "rejected")) return false;
    if (f.city && !base[1]?.toLowerCase().includes(f.city)) return false;
    if (f.avail && busy.has(id)) return false;
    if (q && ![...base, ...ps.flatMap((p) => [p.acronym, p.title])].join(" ").toLowerCase().includes(q)) return false;
    return true;
  };
  const shown = crew.filter((c) => keep(c.user_id, [c.full_name, c.city ?? "", c.role_title ?? "", ...(c.skills ?? [])]));
  const staffShown = staffList.filter((p) => keep(p.id, [p.full_name ?? "", "", p.role_title ?? ""]));

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/crew" title={title}>
      <div className="head">
        <div><h1>{title}</h1><p className="sub">{isLab ? `${crew.length} freelancer${crew.length === 1 ? "" : "s"} on the ${m.orgs.name} crew list · ${(staffProfiles ?? []).length} office staff` : `${(staffProfiles ?? []).length} people at ${m.orgs.name}`}</p></div>
        {isAdmin && <div className="acts"><Link className="btn pri" href="/team">Invite {isLab ? "crew" : "staff"}</Link></div>}
      </div>
      <Flash msg={sp.msg} err={sp.err} />

      <form className="box sec roster-filters" action="/crew" data-testid="roster-filters">
        <label className="f">Name or keyword<input name="q" defaultValue={sp.q ?? ""} placeholder="Name, position, city or skill" aria-label="Search crew" /></label>
        <label className="f">Department<select name="dept" defaultValue={f.dept} data-testid="rf-dept"><option value="">Any</option>{deptOpts.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="f">Position (any qualified)<select name="pos" defaultValue={f.pos} data-testid="rf-pos"><option value="">Any</option>{posOpts.map((x) => <option key={x.position_id} value={x.position_id}>{posLabel(x)}</option>)}</select></label>
        <label className="f">Preferred position<select name="pref" defaultValue={f.pref} data-testid="rf-pref"><option value="">Any</option>{prefOpts.map((x) => <option key={x.position_id} value={x.position_id}>{posLabel(x)}</option>)}</select></label>
        <label className="f">Experience level (at least)<select name="level" defaultValue={f.level} data-testid="rf-level"><option value="">Any</option>{Object.entries(LEVEL_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="f">Years (at least)<input name="years" type="number" min={0} max={60} step={0.5} defaultValue={f.years} data-testid="rf-years" /></label>
        <label className="f">Specialization<select name="skill" defaultValue={f.skill} data-testid="rf-skill"><option value="">Any</option>{skillOpts.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="f">Certification<select name="cert" defaultValue={f.cert} data-testid="rf-cert"><option value="">Any</option>{certOpts.map((n) => <option key={n}>{n}</option>)}</select></label>
        <label className="f">Location<input name="city" defaultValue={sp.city ?? ""} placeholder="City" data-testid="rf-city" /></label>
        <label className="f">Available on<input name="avail" type="date" defaultValue={f.avail} data-testid="rf-avail" /></label>
        <div className="row" style={{ gap: 8, alignSelf: "end" }}><button className="btn pri" data-testid="rf-apply">Filter</button>{filtering && <Link className="btn" href="/crew">Clear</Link>}</div>
        {filtering && <div className="small mut full" data-testid="rf-count">{shown.length + staffShown.length} match{shown.length + staffShown.length === 1 ? "" : "es"}. Levels, years and certifications are self-reported unless marked verified.</div>}
      </form>
      {isLab && (
        <>
          {crewErr ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load your crew list. Refresh the page to try again.</div> : shown.length === 0 ? <div className="empty">{crew.length ? "No one on the crew list matches." : "No freelancers on your crew list yet. Invite them from Team & invites."}</div> : (
            <div className="cards sec">{shown.map((c) => (
              <div key={c.user_id} className="box" data-testid="crew-card" data-name={c.full_name}>
                <div className="row"><Avatar name={c.full_name} photo={photos.get(c.user_id)} /><div style={{ minWidth: 0 }}><b>{c.full_name}</b> <EvalBadge pro={pro.get(c.user_id)} /><div className="small mut" data-testid="under-name">{underName(pro.get(c.user_id), c.role_title) ?? "Freelancer"}</div>{c.city && <div className="small mut">{c.city}</div>}</div>
                  {c.upcoming > 0 && <span className="chip green" style={{ marginLeft: "auto" }}>{c.upcoming} upcoming</span>}</div>
                {(c.skills ?? []).length > 0 && <div className="row" style={{ gap: 4, marginTop: 10 }}>{c.skills.map((k) => <span key={k} className="chip">{k}</span>)}</div>}
                <Quals pro={pro.get(c.user_id)} hit={f.pos} />
                {c.bio && <p className="small mut" style={{ marginTop: 8 }}>{c.bio}</p>}
                <div className="kv small" style={{ marginTop: 10 }}>
                  <span className="mut">Phone</span><span>{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : "Not added"}</span>
                  <span className="mut">Email</span><span style={{ overflowWrap: "anywhere" }}>{c.email}</span>
                  <span className="mut">Default rate</span><span data-testid="crew-rate">{c.default_rate ? `${money(c.default_rate)}/${c.rate_unit === "day" ? "day" : "h"}` : "Not set"}</span>
                  <span className="mut">Shows worked</span><span>{c.confirmed_total}</span>
                </div>
                {c.notes && <p className="small" style={{ marginTop: 8, padding: "6px 10px", background: "var(--panel)", borderRadius: 8 }}><b>Private note:</b> {c.notes}</p>}
                {isAdmin && (
                  <details style={{ marginTop: 10 }}>
                    <summary className="small mut" style={{ cursor: "pointer" }}>Edit rate and private note</summary>
                    <form action={saveTerms} className="inl">
                      <input type="hidden" name="org" value={m.org_id} /><input type="hidden" name="user" value={c.user_id} />
                      <label className="f short">Rate $<input name="rate" type="number" min="0" step="0.5" defaultValue={c.default_rate ?? ""} /></label>
                      <label className="f short">Per<select name="unit" defaultValue={c.rate_unit}><option value="hour">hour</option><option value="day">day</option></select></label>
                      <label className="f" style={{ flexBasis: "100%" }}>Private note (only {m.orgs.name} sees this)<input name="notes" defaultValue={c.notes ?? ""} maxLength={300} /></label>
                      <button className="btn sm">Save</button>
                    </form>
                  </details>
                )}
              </div>
            ))}</div>
          )}
          <p className="note">Rates and notes here are private to {m.orgs.name}. Planners and production companies never see them.</p>
        </>
      )}

      <section className="box">
        <div className="bh"><h2>{isLab ? "Office staff" : "Staff"}</h2></div>
        {staffErr ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load staff. Refresh the page to try again.</div> : staffShown.length === 0 && <div className="empty">No staff match.</div>}
        <div className="list">{staffShown.map((p) => {
          const role = (staffRows ?? []).find((r) => r.user_id === p.id)?.role;
          return (
            <div key={p.id} className="li" data-testid="staff-row" data-name={p.full_name}><Avatar name={p.full_name ?? "?"} photo={photos.get(p.id)} />
              <div style={{ minWidth: 0 }}><b>{p.full_name}</b> <EvalBadge pro={pro.get(p.id)} /><div className="small mut" data-testid="under-name">{[underName(pro.get(p.id), p.role_title), p.phone].filter(Boolean).join(" · ")}</div>
                <Quals pro={pro.get(p.id)} hit={f.pos} /></div>
              <span className={`chip ${role === "admin" ? "blue" : ""}`}>{role}</span></div>
          );
        })}</div>
      </section>
    </Shell>
  );
}
