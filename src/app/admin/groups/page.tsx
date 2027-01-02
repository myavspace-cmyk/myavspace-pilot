import { redirect } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { myAdmin, routeFor } from "@/lib/admin";
import { featureOn } from "@/lib/flags";
import { GROUPS_FLAG, type Rules } from "@/lib/groups";
import { pauseGroup, saveRules } from "./actions";

// Super Admin: platform rules for message groups, and pausing a group. Messages themselves aren't shown here.
type G = { id: string; title: string; created_at: string; creator: string; paused: boolean; reason: string | null; closed: boolean; members: number; messages: number };
export const dynamic = "force-dynamic";
export default async function AdminGroups({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser(); const admin = await myAdmin();
  if (!featureOn(GROUPS_FLAG) || !admin || admin.role !== "super_admin") redirect("/");
  if (admin.state !== "ok") redirect(routeFor(admin.state, "/admin/groups"));
  const sp = await searchParams; const { data, error } = await s.supabase.rpc("admin_groups");
  const d = data as { rules: Rules; total: number; groups: G[]; mod?: { waiting: number; stuck: number; last: string | null } } | null; const r = d?.rules;
  const num = (k: keyof Rules, label: string, min: number, max: number, step = 1, need = true) => <label className="f">{label}<input name={k} type="number" min={min} max={max} step={step} required={need} defaultValue={(r?.[k] as number | null) ?? ""} /></label>;
  const check = (k: keyof Rules, label: string) => <label className="row small full" style={{ gap: 10, flexWrap: "nowrap", minHeight: 32 }}><input type="checkbox" name={k} value="1" defaultChecked={!!r?.[k]} style={{ width: 20, height: 20, flex: "none" }} /> {label}</label>;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/groups" title="Message Groups">
      <div className="head"><div><h1>Message Groups</h1><p className="sub">Rules for every group. Changes are recorded in the admin log.</p></div></div><Flash msg={sp.msg} err={sp.err} />
      {error || !r ? <p className="empty">Groups are unavailable. The database update must be applied first.</p> : <>
        <form action={saveRules} className="box sec form" data-testid="group-rules">
          <h2 className="full" style={{ margin: 0 }}>Groups {r.open ? <span className="chip green">On</span> : <span className="chip red">Off</span>}</h2>
          {check("open", "Members can create, join and use groups")}{check("photos", "Groups may allow photos")}<p className="small mut full" style={{ margin: 0 }}>Each group's creator decides whether new members need approval.</p>
          {num("max_groups", "Groups one person can run", 1, 100)}{num("max_members", "Members per group", 2, 5000)}{num("max_subadmins", "Sub admins per group", 0, 50)}{num("max_message", "Characters per message", 100, 8000)}{num("per_minute", "Messages per person per minute", 1, 120)}
          <label className="f full">Reasons for removing a member (one per line)<textarea name="reasons" rows={7} defaultValue={r.reasons.join("\n")} /><span className="small mut">&quot;Other&quot; always stays and needs a note.</span></label>
          {r.ai_mod !== undefined && <><h2 className="full" style={{ margin: 0 }}>AI moderator {r.ai_mod ? <span className="chip green">On</span> : <span className="chip red">Off</span>}</h2>
          <input type="hidden" name="ai_shown" value="1" />
          <p className="small mut full" style={{ margin: 0 }}>Checks messages and photos before they post. Questionable ones wait for the group&apos;s admins. Each creator can turn it off for their group. Set up the checker before turning this on, or every message will wait for an admin.</p>
          {check("ai_mod", "Use the AI moderator in groups")}{check("ai_mod_plus", "Plus: also look for spam, scams and off-topic posts (paid)")}
          {d!.mod && <p className="small full" style={{ margin: 0 }} data-testid="mod-status">{d!.mod.waiting} waiting for review{d!.mod.stuck > 0 ? `, ${d!.mod.stuck} of them couldn't be checked` : ""}. {d!.mod.last ? `Last check: ${new Date(d!.mod.last).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET.` : "No checks yet."}</p>}</>}
          <h2 className="full" style={{ margin: 0 }}>Money <span className="chip">Not active yet</span></h2>
          <p className="small mut full" style={{ margin: 0 }}>Saved for when payments are connected. Nobody is charged or paid today.</p>
          {num("fee_pct", "MAVS share of member fees (%)", 0, 100, 0.01)}
          <label className="f">Card processing paid by<select name="processing_paid_by" defaultValue={r.processing_paid_by}><option value="creator">Group creator</option><option value="mavs">MAVS</option></select></label>
          {num("ad_share_pct", "Creator's share of ad revenue (%), blank if not decided", 0, 100, 0.01, false)}
          <div className="row full"><button className="btn sm pri">Save rules</button></div></form>
        <section className="box sec"><h2 style={{ marginTop: 0 }}>All groups ({d!.total})</h2>{d!.total > d!.groups.length && <p className="small mut">Showing the newest {d!.groups.length}.</p>}
          {!d!.groups.length ? <div className="empty">No groups yet.</div> : d!.groups.map((g) => <div key={g.id} style={{ borderTop: "1px solid var(--line)", padding: "10px 0" }} data-testid="admin-group"><b>{g.title}</b> {g.paused && <span className="chip red">Paused</span>}{g.closed && <span className="chip">Closed</span>}
            <p className="small mut" style={{ margin: "2px 0 8px" }}>{g.creator} · {g.members} members · {g.messages} messages{g.reason ? ` · ${g.reason}` : ""}</p>
            <form action={pauseGroup} className="row"><input type="hidden" name="group" value={g.id} /><input type="hidden" name="on" value={g.paused ? "0" : "1"} />{!g.paused && <input name="reason" required minLength={3} maxLength={300} placeholder="Reason (the creator sees it)" aria-label={`Reason for pausing ${g.title}`} />}<button className="btn sm">{g.paused ? "Resume" : "Pause"}</button></form></div>)}</section></>}
    </Shell>
  );
}
