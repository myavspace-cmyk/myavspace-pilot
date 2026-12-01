import Link from "next/link";
import Shell, { Avatar, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { saveTerms } from "./actions";

type Crew = { user_id: string; full_name: string; email: string; phone: string | null; role_title: string | null; city: string | null; skills: string[];
  bio: string | null; default_rate: number | null; rate_unit: string; notes: string | null; upcoming: number; confirmed_total: number };

export default async function CrewPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const m = s.memberships[0];
  if (!m) return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/crew" title="Crew">
      <div className="empty">Crew lists belong to companies. Your own details are on your <Link href="/profile">profile</Link>.</div>
    </Shell>
  );
  const isLab = m.orgs.kind === "labor";
  const isAdmin = m.role === "admin";
  const title = isLab ? "Crew Roster" : "Staff Roster";
  const q = (sp.q ?? "").trim().toLowerCase();

  const { data: staffRows } = await s.supabase.from("memberships").select("user_id, role").eq("org_id", m.org_id);
  const ids = (staffRows ?? []).map((r) => r.user_id);
  const { data: staffProfiles } = ids.length ? await s.supabase.from("profiles").select("id, full_name, email, phone, role_title").in("id", ids).order("full_name") : { data: [] };
  const crew = isLab ? (((await s.supabase.rpc("labor_crew", { p_labor_org: m.org_id })).data ?? []) as Crew[]) : [];
  const shown = crew.filter((c) => !q || [c.full_name, c.role_title, c.city, ...(c.skills ?? [])].join(" ").toLowerCase().includes(q));

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/crew" title={title}>
      <div className="head">
        <div><h1>{title}</h1><p className="sub">{isLab ? `${crew.length} freelancer${crew.length === 1 ? "" : "s"} on the ${m.orgs.name} crew list · ${(staffProfiles ?? []).length} office staff` : `${(staffProfiles ?? []).length} people at ${m.orgs.name}`}</p></div>
        {isAdmin && <div className="acts"><Link className="btn pri" href="/team">Invite {isLab ? "crew" : "staff"}</Link></div>}
      </div>
      <Flash msg={sp.msg} err={sp.err} />

      {isLab && (
        <>
          <form className="row sec" action="/crew">
            <label className="f" style={{ flex: 1 }}><input name="q" defaultValue={sp.q ?? ""} placeholder="Search by name, role, city or skill" aria-label="Search crew" /></label>
            <button className="btn">Search</button>
          </form>
          {shown.length === 0 ? <div className="empty">{crew.length ? "No one matches that search." : "No freelancers on your crew list yet. Invite them from Team & invites."}</div> : (
            <div className="cards sec">{shown.map((c) => (
              <div key={c.user_id} className="box" data-testid="crew-card">
                <div className="row"><Avatar name={c.full_name} /><div style={{ minWidth: 0 }}><b>{c.full_name}</b><div className="small mut">{[c.role_title, c.city].filter(Boolean).join(" · ") || "Freelancer"}</div></div>
                  {c.upcoming > 0 && <span className="chip green" style={{ marginLeft: "auto" }}>{c.upcoming} upcoming</span>}</div>
                {(c.skills ?? []).length > 0 && <div className="row" style={{ gap: 4, marginTop: 10 }}>{c.skills.map((k) => <span key={k} className="chip">{k}</span>)}</div>}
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
        <div className="list">{(staffProfiles ?? []).map((p) => {
          const role = (staffRows ?? []).find((r) => r.user_id === p.id)?.role;
          return (
            <div key={p.id} className="li"><Avatar name={p.full_name ?? "?"} />
              <div><b>{p.full_name}</b><div className="small mut">{[p.role_title, p.phone].filter(Boolean).join(" · ")}</div></div>
              <span className={`chip ${role === "admin" ? "blue" : ""}`}>{role}</span></div>
          );
        })}</div>
      </section>
    </Shell>
  );
}
