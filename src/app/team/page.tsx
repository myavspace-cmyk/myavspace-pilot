import { redirect } from "next/navigation";
import Shell, { Avatar } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { SITE_URL } from "@/lib/env";
import { invite } from "./actions";

export default async function Team({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const admin = s.memberships.filter((m) => m.role === "admin");
  if (admin.length === 0) redirect("/");
  const orgIds = admin.map((m) => m.org_id);
  const [{ data: invites }, { data: members }, { data: crew }] = await Promise.all([
    s.supabase.from("pilot_invites").select("email, full_name, role, org_id, freelancer_of, accepted_at, created_at").order("created_at", { ascending: false }),
    s.supabase.from("memberships").select("org_id, role, user_id").in("org_id", orgIds),
    s.supabase.from("labor_roster").select("labor_org, user_id").in("labor_org", orgIds),
  ]);
  const ids = [...new Set([...(members ?? []).map((m) => m.user_id), ...(crew ?? []).map((c) => c.user_id)])];
  const { data: profiles } = ids.length ? await s.supabase.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
  const pn = new Map((profiles ?? []).map((p) => [p.id, p]));
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/team" title="Team & invites">
      <div className="head"><div><h1>Team &amp; invites</h1><p className="sub">Only invited emails can create an account.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <section className="box sec">
        <div className="bh"><h2>Invite someone</h2></div>
        <p className="small mut" style={{ marginBottom: 12 }}>After inviting, send them <b>{SITE_URL}/login</b>. They request a sign-in link with the invited email.</p>
        <form action={invite} className="form">
          <label className="f">Full name<input name="name" required /></label>
          <label className="f">Email<input name="email" type="email" required /></label>
          <label className="f">Company<select name="org">{admin.map((m) => <option key={m.org_id} value={m.org_id}>{m.orgs.name}</option>)}</select></label>
          <label className="f">Type<select name="type"><option value="staff">Staff member</option>{admin.some((m) => m.orgs.kind === "labor") && <option value="freelancer">Freelancer on our crew list</option>}</select></label>
          <label className="row small full"><input type="checkbox" name="admin" /> Make them an admin (staff only; can invite others and manage the company)</label>
          <div className="full"><button className="btn pri">Add invite</button></div>
        </form>
      </section>
      <div className="grid g2">
        <section className="box">
          <div className="bh"><h2>Invites</h2></div>
          {(invites ?? []).length === 0 ? <div className="empty">No invites yet.</div> : (
            <table className="stack"><thead><tr><th>Name</th><th>Email</th><th>Type</th><th>Status</th></tr></thead>
              <tbody>{(invites ?? []).map((i) => <tr key={i.email}><td data-l="Name">{i.full_name}</td><td data-l="Email" className="small">{i.email}</td><td data-l="Type">{i.freelancer_of ? "Freelancer" : i.role}</td><td data-l="Status"><span className={`chip ${i.accepted_at ? "green" : "amber"}`}>{i.accepted_at ? "Joined" : "Invited"}</span></td></tr>)}</tbody></table>
          )}
        </section>
        <div className="grid" style={{ alignContent: "start" }}>
          {admin.map((m) => (
            <section className="box" key={m.org_id}>
              <div className="bh"><h2>{m.orgs.name}</h2></div>
              <div className="list">{(members ?? []).filter((x) => x.org_id === m.org_id).map((x) => (
                <div key={x.user_id} className="li"><Avatar name={pn.get(x.user_id)?.full_name ?? "?"} /><b>{pn.get(x.user_id)?.full_name}</b><span className="chip">{x.role}</span></div>
              ))}</div>
              {m.orgs.kind === "labor" && <><h3 style={{ margin: "14px 0 4px" }}>Crew list</h3><div className="list">{(crew ?? []).filter((c) => c.labor_org === m.org_id).map((c) => (
                <div key={c.user_id} className="li"><Avatar name={pn.get(c.user_id)?.full_name ?? "?"} /><b>{pn.get(c.user_id)?.full_name}</b><span className="chip blue">Freelancer</span></div>
              ))}</div></>}
            </section>
          ))}
        </div>
      </div>
    </Shell>
  );
}
