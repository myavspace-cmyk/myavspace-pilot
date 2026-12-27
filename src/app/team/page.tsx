import { loadPersonPhotos } from "@/lib/person-photos";
import { companyStaff } from "@/lib/company-scope";
import { redirect } from "next/navigation";
import BrandingEditor, { type BrandingRow, type BrandingStatus } from "./BrandingEditor";
import { featureOn } from "@/lib/flags";
import Shell, { Avatar } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { SITE_URL } from "@/lib/env";
import Link from "next/link";
import { invite, setDepartment, setInHouse } from "./actions";
import { decideSignup } from "@/app/admin/signups/actions";

export default async function Team({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const admin = s.memberships.filter((m) => m.role === "admin");
  if (admin.length === 0) redirect("/");
  const orgIds = admin.map((m) => m.org_id);
  const [{ data: invites, error: invErr }, { data: members, error: memErr }, { data: crew }, { data: joins }] = await Promise.all([
    s.supabase.from("pilot_invites").select("email, full_name, role, org_id, freelancer_of, accepted_at, created_at").order("created_at", { ascending: false }),
    s.supabase.from("memberships").select("org_id, role, user_id, department").in("org_id", orgIds),
    s.supabase.from("labor_roster").select("labor_org, user_id, staff").in("labor_org", orgIds),
    s.supabase.from("signup_requests").select("id, org_id, email, full_name, phone, city, note, created_at").eq("kind", "join").eq("status", "pending").in("org_id", orgIds).order("created_at"),
  ]);
  type Join = { id: string; org_id: string; email: string; full_name: string; phone: string | null; city: string | null; note: string | null; created_at: string };
  const joinList = (joins ?? []) as Join[];
  const ids = [...new Set([...(members ?? []).map((m) => m.user_id), ...(crew ?? []).map((c) => c.user_id)])];
  const { data: profiles } = ids.length ? await s.supabase.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
  const pn = new Map((profiles ?? []).map((p) => [p.id, p]));
  const photos = await loadPersonPhotos(s.supabase, ids);
  // Company branding (company_branding switch): company admins only. Read through the database functions, which answer
  // only while branding is on in the database; a missing function means the database update isn't applied.
  const brandOrgs = admin.filter((m) => ["production", "labor", "planner"].includes(m.orgs.kind)).map((m) => ({ org_id: m.org_id, name: m.orgs.name }));
  const branding = featureOn("company_branding") && brandOrgs.length ? await loadBrandingSettings(s.supabase, brandOrgs.map((o) => o.org_id)) : null;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/team" title="Team & invites">
      <div className="head"><div><h1>Team &amp; invites</h1><p className="sub">Invite people, or approve people who asked to join from the sign-up page.</p></div>
        {featureOn("access_admin") && admin.some((m) => m.orgs?.kind === "production" || m.orgs?.kind === "labor") && <Link className="btn ghost" href="/team/access" data-testid="access-link">Finance and pay access</Link>}</div>
      <Flash msg={sp.msg} err={sp.err} />
      {joinList.length > 0 && (
        <section className="box sec" data-testid="join-requests">
          <div className="bh"><h2>Asking to join</h2><span className="chip amber">{joinList.length}</span></div>
          {joinList.map((j) => (
            <div key={j.id} className="box flat" style={{ marginBottom: 8 }} data-testid="join-row" data-email={j.email}>
              <div><b>{j.full_name}</b> <span className="small mut">{j.email}{j.phone ? ` · ${j.phone}` : ""}{j.city ? ` · ${j.city}` : ""} · wants to join {admin.find((m) => m.org_id === j.org_id)?.orgs.name}</span></div>
              {j.note && <p className="small mut" style={{ margin: "4px 0 0" }}>{j.note}</p>}
              <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                <form action={decideSignup} className="row" style={{ gap: 6 }}>
                  <input type="hidden" name="id" value={j.id} /><input type="hidden" name="approve" value="1" /><input type="hidden" name="back" value="/team" /><input type="hidden" name="email" value={j.email} />
                  <select name="role" aria-label={`Role for ${j.full_name}`} data-testid="join-role"><option value="member">Member</option><option value="admin">Admin</option></select>
                  <button className="btn sm pri" data-testid="join-approve">Approve</button></form>
                <form action={decideSignup}><input type="hidden" name="id" value={j.id} /><input type="hidden" name="approve" value="0" /><input type="hidden" name="back" value="/team" />
                  <button className="btn sm ghost" data-testid="join-decline">Decline</button></form>
              </div>
            </div>))}
          <p className="small mut" style={{ margin: "6px 0 0" }}>Only approve people you know work with you. Approved people sign in at {SITE_URL}/login with that email.</p>
        </section>)}
      {branding && <BrandingEditor orgs={brandOrgs} rows={branding.rows} status={branding.status} />}
      <section className="box sec">
        <div className="bh"><h2>Invite someone</h2></div>
        <p className="small mut" style={{ marginBottom: 12 }}>After inviting, send them <b>{SITE_URL}/login</b>. They request a sign-in link with the invited email.</p>
        <form action={invite} className="form">
          <label className="f">Full name<input name="name" required /></label>
          <label className="f">Email<input name="email" type="email" required /></label>
          <label className="f">Company<select name="org">{admin.map((m) => <option key={m.org_id} value={m.org_id}>{m.orgs.name}</option>)}</select></label>
          <label className="f">Type<select name="type"><option value="staff">Staff member</option>{admin.some((m) => m.orgs.kind !== "planner") && <option value="freelancer">Freelancer on our crew list</option>}</select></label>
          <label className="row small full"><input type="checkbox" name="admin" /> Make them an admin (staff only; can invite others and manage the company)</label>
          <div className="full"><button className="btn pri">Add invite</button></div>
        </form>
      </section>
      <div className="grid g2">
        <section className="box">
          <div className="bh"><h2>Invites</h2></div>
          {invErr ? <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load invites. Refresh the page to try again.</div> : (invites ?? []).length === 0 ? <div className="empty">No invites yet.</div> : (
            <table className="stack"><thead><tr><th>Name</th><th>Email</th><th>Type</th><th>Status</th></tr></thead>
              <tbody>{(invites ?? []).map((i) => <tr key={i.email}><td data-l="Name">{i.full_name}</td><td data-l="Email" className="small">{i.email}</td><td data-l="Type">{i.freelancer_of ? "Freelancer" : i.role}</td><td data-l="Status"><span className={`chip ${i.accepted_at ? "green" : "amber"}`}>{i.accepted_at ? "Joined" : "Invited"}</span></td></tr>)}</tbody></table>
          )}
        </section>
        <div className="grid" style={{ alignContent: "start" }}>
          {admin.map((m) => (
            <section className="box" key={m.org_id}>
              <div className="bh"><h2>{m.orgs.name}</h2></div>
              {m.orgs.kind === "production" && <p className="small mut" style={{ margin: "0 0 8px" }}>Labor department members are labor coordinators: they send staffing to your in-house crew or outside companies and book your in-house crew. In-house crew can be offered work on your shows.</p>}
              {memErr && <div className="flash err" role="alert" data-testid="load-error">Couldn&apos;t load members. Refresh the page to try again.</div>}
              <div className="list">{(members ?? []).filter((x) => x.org_id === m.org_id).map((x) => {
                const inHouse = (crew ?? []).some((c) => c.labor_org === m.org_id && c.user_id === x.user_id && c.staff);
                return (
                <div key={x.user_id} data-testid="member-row" data-name={pn.get(x.user_id)?.full_name ?? ""}>
                  <div className="li"><Avatar name={pn.get(x.user_id)?.full_name ?? "?"} photo={photos.get(x.user_id)} /><b>{pn.get(x.user_id)?.full_name}</b>
                    <span className="row" style={{ gap: 4, flexWrap: "wrap" }}><span className="chip">{x.role}</span>{x.department && <span className="chip blue">{x.department === "labor" ? "Labor" : "Warehouse"}</span>}{inHouse && <span className="chip green" data-testid="in-house-chip">In-house crew</span>}</span></div>
                  {m.orgs.kind === "labor" && x.role !== "admin" && (
                    <div className="row" style={{ gap: 6, flexWrap: "wrap", margin: "0 0 10px 42px" }}>
                      {/* Same rule as production companies: the labor department sees crew pay and private roster notes.
                          Saving a department needs the reviewed database update (migration 0b); until then it is refused. */}
                      <form action={setDepartment} className="row" style={{ gap: 4 }}>
                        <input type="hidden" name="org" value={m.org_id} /><input type="hidden" name="user" value={x.user_id} />
                        <select name="department" defaultValue={x.department ?? ""} aria-label="Crew pay access" data-testid="labor-department-select">
                          <option value="labor">Crew coordinator (sees crew pay and notes)</option><option value="">No crew pay or notes</option>
                        </select>
                        <button className="btn sm" data-testid="save-labor-department">Save</button>
                      </form>
                    </div>)}
                  {m.orgs.kind === "production" && <>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap", margin: "0 0 10px 42px" }}>
                      <form action={setDepartment} className="row" style={{ gap: 4 }}>
                        <input type="hidden" name="org" value={m.org_id} /><input type="hidden" name="user" value={x.user_id} />
                        <select name="department" defaultValue={x.department ?? ""} aria-label="Department" data-testid="department-select">
                          <option value="">No department</option><option value="labor">Labor</option><option value="warehouse">Warehouse</option>
                        </select>
                        <button className="btn sm" data-testid="save-department">Save</button>
                      </form>
                      <form action={setInHouse}>
                        <input type="hidden" name="org" value={m.org_id} /><input type="hidden" name="user" value={x.user_id} /><input type="hidden" name="on" value={inHouse ? "0" : "1"} />
                        <button className="btn sm" data-testid="toggle-in-house">{inHouse ? "Remove from crew" : "Add to in-house crew"}</button>
                      </form>
                    </div>
                  </>}
                </div>
              ); })}</div>
              {m.orgs.kind !== "planner" && (crew ?? []).some((c) => c.labor_org === m.org_id && !c.staff) && <><h3 style={{ margin: "14px 0 4px" }}>{m.orgs.kind === "labor" ? "Crew list" : "Freelancers on our crew list"}</h3><div className="list">{(crew ?? []).filter((c) => c.labor_org === m.org_id && !c.staff).map((c) => (
                <div key={c.user_id} className="li"><Avatar name={pn.get(c.user_id)?.full_name ?? "?"} photo={photos.get(c.user_id)} /><b>{pn.get(c.user_id)?.full_name}</b><span className="chip blue">Freelancer</span></div>
              ))}</div></>}
            </section>
          ))}
        </div>
      </div>
    </Shell>
  );
}

// Branding settings for the companies this admin runs: "not-applied" (database update missing), "off" (switched off in
// the database) or "on" with each company's current row (absent = never saved, version 0).
async function loadBrandingSettings(sb: Awaited<ReturnType<typeof requireUser>>["supabase"], orgIds: string[]): Promise<{ status: BrandingStatus; rows: BrandingRow[] }> {
  const on = await sb.rpc("org_branding_available");
  if (on.error) return { status: "not-applied", rows: [] };
  if (on.data !== true) return { status: "off", rows: [] };
  const res = await Promise.all(orgIds.map((id) => sb.rpc("get_org_branding", { p_org: id })));
  const rows = res.flatMap((r) => (!r.error && Array.isArray(r.data) ? (r.data as BrandingRow[]) : []));
  return { status: "on", rows };
}
