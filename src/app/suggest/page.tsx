import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell, { Chip, fmtDate } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { decideSuggestion, removeSuggestion, saveSuggestion, setThreshold, voteSuggestion } from "./actions";

type Sg = { id: string; scope: string; workspace: string; author_name: string; author_label: string | null; mine: boolean; title: string; body: string; area: string; status: string;
  threshold: number; votes: number; voted: boolean; can_review: boolean; decision_note: string | null; created_at: string };
const ST: Record<string, [string, string]> = { open: ["Open for Voting", "sent"], review: ["Under Review", "pending"], approved: ["Approved", "approved"], declined: ["Declined", "declined"], implemented: ["Implemented", "approved"] };
const AREAS = ["Schedule and calendar", "Gigs and Find Work", "Run of Show and rooms", "Rosters and crew", "Quotes and invoices", "Notifications", "Events and productions", "Profile and settings", "Other"];

export default async function Suggest({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const org = s.memberships[0]?.orgs;
  const { data } = await s.supabase.rpc("list_suggestions");
  const all = (data ?? []) as Sg[];
  const reviewable = all.filter((x) => x.can_review && (x.status === "review" || x.status === "approved"));
  // New ideas are app-wide only. Older company-only ideas stay private and get their own tab only if any are visible.
  const older = all.filter((x) => x.scope === "workspace");
  const TABS: [string, string][] = [["all", "All"], ["app", "MyAVSpace"], ["mine", "Mine"],
    ...(older.length ? [["workspace", `${org ? org.name : "Private"} only (older)`] as [string, string]] : []),
    ...(reviewable.length ? [["review", `Needs review (${reviewable.length})`] as [string, string]] : [])];
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "all";
  const list = tab === "workspace" ? all.filter((x) => x.scope === "workspace") : tab === "app" ? all.filter((x) => x.scope === "app") : tab === "mine" ? all.filter((x) => x.mine) : tab === "review" ? reviewable : all;
  const H = ({ n, val }: { n: string; val: string }) => <input type="hidden" name={n} value={val} />;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/suggest" title="Suggest a Change">
      <div className="head"><div><h1>Suggest a Change</h1><p className="sub">Propose an improvement, vote on ideas, and follow what happens to them.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <details className="box sec" data-testid="new-suggestion">
        <summary><b>New suggestion</b></summary>
        <form action={saveSuggestion} className="sec" style={{ display: "grid", gap: 8 }}>
          <H n="tab" val={tab} />
          <label className="f">Title<input name="title" required minLength={3} maxLength={140} placeholder="e.g. Show crew phone numbers on the call sheet" data-testid="sg-title" /></label>
          <label className="f">What should change, and why?<textarea name="body" required rows={3} maxLength={2000} data-testid="sg-body" /></label>
          <div className="inl">
            <label className="f">Area<select name="area" data-testid="sg-area">{AREAS.map((a) => <option key={a}>{a}</option>)}</select></label>
            <H n="scope" val="app" />
            <button className="btn pri" data-testid="sg-send">Post suggestion</button>
          </div>
          <p className="small mut" style={{ margin: 0 }} data-testid="sg-route">Suggestions go to MyAVSpace, where everyone can vote. Your vote counts automatically. When an idea reaches its vote threshold it moves to Under Review, and the MyAVSpace team approves or declines it.</p>
        </form>
      </details>
      <div className="tabs">{TABS.map(([k, l]) => <Link key={k} href={k === "all" ? "/suggest" : `/suggest?tab=${k}`} className={tab === k ? "on" : ""} data-testid={`sgtab-${k}`}>{l}</Link>)}</div>
      {list.length === 0 && <div className="empty">"No suggestions here yet."</div>}
      {list.map((x) => {
        const st = ST[x.status] ?? [x.status, ""];
        return (
          <article key={x.id} className="box sec" data-testid="suggestion" data-title={x.title} data-status={x.status}>
            <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><h3 style={{ margin: 0 }}>{x.title}</h3><Chip s={st[1]} label={st[0]} testid="sg-status" /></div>
            <div className="small mut" style={{ margin: "6px 0" }}>
              {x.author_label === "" ? "Suggested by MyAVSpace" : <>by <b>{x.author_name}</b>{x.author_label ? ` · ${x.author_label}` : ""}</>} · {x.area} · {x.scope === "app" ? "MyAVSpace (app-wide)" : `🔒 ${x.workspace === "Your freelance workspace" ? "Only you" : `${x.workspace} only`}`} · {fmtDate(x.created_at.slice(0, 10))}
            </div>
            <p style={{ margin: "6px 0" }}>{x.body}</p>
            {x.decision_note && <div className="small" data-testid="sg-note"><b>Reviewer note:</b> {x.decision_note}</div>}
            <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              <span className="small" data-testid="sg-votes">{x.votes} of {x.threshold} votes</span>
              {x.status === "open" && <form action={voteSuggestion}><H n="id" val={x.id} /><H n="on" val={x.voted ? "0" : "1"} /><H n="tab" val={tab} />
                <button className={`btn sm${x.voted ? " pri" : ""}`} aria-pressed={x.voted} data-testid="sg-vote">{x.voted ? "✓ Voted · Withdraw vote" : "▲ Vote"}</button></form>}
              {x.can_review && (x.status === "open" || x.status === "review") && (
                <form action={decideSuggestion} className="inl"><H n="id" val={x.id} /><H n="tab" val={tab} />
                  <input name="note" maxLength={500} placeholder="Note to voters (optional)" data-testid="sg-decide-note" />
                  <button className="btn sm pri" name="status" value="approved" data-testid="sg-approve">Approve</button>
                  <button className="btn sm" name="status" value="declined" data-testid="sg-decline">Decline</button></form>
              )}
              {x.can_review && x.status === "approved" && <form action={decideSuggestion}><H n="id" val={x.id} /><H n="tab" val={tab} /><button className="btn sm" name="status" value="implemented" data-testid="sg-implemented">Mark Implemented</button></form>}
              {x.can_review && x.status === "open" && <form action={setThreshold} className="inl"><H n="id" val={x.id} /><H n="tab" val={tab} />
                <input name="threshold" type="number" min={1} max={500} defaultValue={x.threshold} style={{ width: 70 }} aria-label="Votes needed" /><button className="btn sm">Set votes needed</button></form>}
              {(x.mine && (x.status === "open" || x.status === "declined")) || x.can_review ? <form action={removeSuggestion}><H n="id" val={x.id} /><H n="tab" val={tab} /><button className="btn sm" data-testid="sg-remove">Remove</button></form> : null}
            </div>
          </article>
        );
      })}
    </Shell>
  );
}
