import { redirect } from "next/navigation";
import Shell from "@/app/Shell";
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
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/team">
      <Flash msg={sp.msg} err={sp.err} />
      <h1>Team & invites</h1>
      <section className="card">
        <h2>Invite someone</h2>
        <p className="muted">Only invited emails can create an account. After inviting, send them <b>{SITE_URL}/login</b>. They request a sign-in link with the invited email.</p>
        <form action={invite} className="inline add">
          <input name="name" placeholder="Full name" required />
          <input name="email" type="email" placeholder="Email" required />
          <select name="org">{admin.map((m) => <option key={m.org_id} value={m.org_id}>{m.orgs.name}</option>)}</select>
          <select name="type"><option value="staff">Staff member</option>{admin.some((m) => m.orgs.kind === "labor") && <option value="freelancer">Freelancer on our crew list</option>}</select>
          <label className="inline tiny"><input type="checkbox" name="admin" /> Admin</label>
          <button className="btn primary">Add invite</button>
        </form>
      </section>
      <section className="card">
        <h2>Invites</h2>
        <table><thead><tr><th>Email</th><th>Name</th><th>Type</th><th>Status</th></tr></thead>
          <tbody>{(invites ?? []).map((i) => <tr key={i.email}><td>{i.email}</td><td>{i.full_name}</td><td>{i.freelancer_of ? "Freelancer" : i.role}</td><td>{i.accepted_at ? "Joined" : "Invited"}</td></tr>)}</tbody></table>
      </section>
      {admin.map((m) => (
        <section className="card" key={m.org_id}>
          <h2>{m.orgs.name}</h2>
          <ul>{(members ?? []).filter((x) => x.org_id === m.org_id).map((x) => <li key={x.user_id}>{pn.get(x.user_id)?.full_name} · {x.role}</li>)}</ul>
          {m.orgs.kind === "labor" && <><h3>Crew list</h3><ul>{(crew ?? []).filter((c) => c.labor_org === m.org_id).map((c) => <li key={c.user_id}>{pn.get(c.user_id)?.full_name}</li>)}</ul></>}
        </section>
      ))}
    </Shell>
  );
}
