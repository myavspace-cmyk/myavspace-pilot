import { loadPersonPhotos } from "@/lib/person-photos";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import Shell, { Avatar } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { ACCESS, REASON_MAX, grantable, isMissingDb, type AccessKind } from "@/lib/access-admin";
import { changeAccess } from "./actions";

type Grant = { org_id: string; user_id: string; granted_by: string; reason: string; granted_at: string };
type Log = { id: number; org_id: string; user_id: string; granted: boolean; actor: string; reason: string | null; at: string };
type Member = { org_id: string; user_id: string; role: string; department: string | null };
const KINDS: AccessKind[] = ["finance", "payroll"];
const when = (t: string) => new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

// Finance and payroll access (ships disabled: access_admin). Company admins only, for their own companies only.
// Client finance: production companies. Crew pay: production and labor companies (one rule, migration 0b).
export default async function AccessAdmin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn("access_admin")) notFound();
  const sp = await searchParams;
  const s = await requireUser();
  const admin = s.memberships.filter((m) => m.role === "admin" && KINDS.some((k) => ACCESS[k].orgKinds.includes(m.orgs?.kind ?? "")));
  if (admin.length === 0) redirect("/team");
  const orgIds = admin.map((m) => m.org_id);
  const [mem, ...rest] = await Promise.all([
    s.supabase.from("memberships").select("org_id, user_id, role, department").in("org_id", orgIds),
    ...KINDS.map((k) => s.supabase.from(ACCESS[k].grants).select("org_id, user_id, granted_by, reason, granted_at").in("org_id", orgIds)),
    ...KINDS.map((k) => s.supabase.from(ACCESS[k].log).select("id, org_id, user_id, granted, actor, reason, at").in("org_id", orgIds).order("at", { ascending: false }).limit(50)),
  ]);
  const grants = {} as Record<AccessKind, Grant[] | null>, logs = {} as Record<AccessKind, Log[] | null>;
  let failed = !!mem.error;
  KINDS.forEach((k, i) => {
    const g = rest[i], l = rest[i + KINDS.length];
    // Missing table = database update not applied: no controls for that kind. Any other error: fail closed too.
    grants[k] = g.error ? null : (g.data as Grant[]); logs[k] = l.error ? null : (l.data as Log[]);
    if ((g.error && !isMissingDb(g.error)) || (l.error && !isMissingDb(l.error))) failed = true;
  });
  const members = (mem.data ?? []) as Member[];
  const ids = [...new Set([...members.map((m) => m.user_id), ...KINDS.flatMap((k) => (logs[k] ?? []).map((l) => l.actor))])];
  const { data: profiles } = ids.length ? await s.supabase.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const name = new Map(((profiles ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const nm = (id: string) => name.get(id) ?? "Someone";
  const photos = await loadPersonPhotos(s.supabase, ids);

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/team" title="Finance and pay access">
      <div className="head"><div><h1>Finance and pay access</h1>
        <p className="sub">Give named people read-only access to client finance or crew pay, with a reason. Every change is recorded.</p></div>
        <Link className="btn ghost" href="/team">Back to team</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      {failed && <p className="flash err" role="alert" data-testid="access-error">We couldn't load access settings. Nothing can be changed right now.</p>}
      {!failed && admin.map((m) => (
        <section className="box sec" key={m.org_id} data-testid="access-org" data-org={m.org_id}>
          <div className="bh"><h2>{m.orgs.name}</h2></div>
          {KINDS.filter((k) => ACCESS[k].orgKinds.includes(m.orgs.kind)).map((k) => grants[k] === null
            ? <p key={k} className="small mut" data-testid={`access-unavailable-${k}`}>{ACCESS[k].label}: available once the database update is applied.</p>
            : <div key={k} style={{ marginBottom: 16 }} data-testid={`access-kind-${k}`}>
              <h3 style={{ margin: "0 0 4px" }}>{ACCESS[k].label}</h3>
              <p className="small mut" style={{ margin: "0 0 8px" }}>{ACCESS[k].explains}</p>
              <div className="list">{members.filter((x) => x.org_id === m.org_id && x.user_id !== s.user.id && grantable(k, x)).map((x) => {
                const g = (grants[k] ?? []).find((y) => y.org_id === m.org_id && y.user_id === x.user_id);
                return (
                  <div key={x.user_id} className="li" data-testid="access-row" data-kind={k} data-name={nm(x.user_id)} data-granted={g ? "1" : "0"} style={{ flexWrap: "wrap", gap: 8 }}>
                    <Avatar name={nm(x.user_id)} photo={photos.get(x.user_id)} /><b>{nm(x.user_id)}</b>
                    {g ? <span className="chip green">Granted {when(g.granted_at)}: {g.reason}</span> : <span className="chip">No access</span>}
                    <form action={changeAccess} className="row" style={{ gap: 6, marginLeft: "auto" }}>
                      <input type="hidden" name="kind" value={k} /><input type="hidden" name="org" value={m.org_id} />
                      <input type="hidden" name="user" value={x.user_id} /><input type="hidden" name="on" value={g ? "0" : "1"} />
                      <input name="reason" required maxLength={REASON_MAX} placeholder={g ? "Reason for removing" : "Reason for granting"}
                        aria-label={`Reason to ${g ? "remove" : "grant"} ${ACCESS[k].label} for ${nm(x.user_id)}`} data-testid="access-reason" />
                      <button className={`btn sm ${g ? "" : "pri"}`} data-testid={g ? "access-revoke" : "access-grant"}>{g ? "Remove" : "Grant"}</button>
                    </form>
                  </div>);
              })}</div>
              <details style={{ marginTop: 8 }} data-testid={`access-history-${k}`}>
                <summary className="small">Change history</summary>
                {(logs[k] ?? []).filter((l) => l.org_id === m.org_id).length === 0 ? <div className="empty">No changes yet.</div> : (
                  <table className="stack"><thead><tr><th>When</th><th>Person</th><th>Change</th><th>Reason</th><th>By</th></tr></thead>
                    <tbody>{(logs[k] ?? []).filter((l) => l.org_id === m.org_id).map((l) => (
                      <tr key={l.id} data-testid="access-log-row"><td data-l="When">{when(l.at)}</td><td data-l="Person">{nm(l.user_id)}</td>
                        <td data-l="Change">{l.granted ? "Granted" : "Removed"}</td><td data-l="Reason">{l.reason}</td><td data-l="By">{nm(l.actor)}</td></tr>))}</tbody>
                  </table>)}
              </details>
            </div>)}
          <p className="small mut" style={{ margin: 0 }}>Admins and labor coordinators already have this access, and you can't change your own.</p>
        </section>))}
    </Shell>
  );
}
