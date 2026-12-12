import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell, { money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { cancelEvaluation, requestEvaluation } from "@/app/evaluations/actions";

type Offer = { org_id: string; org_name: string; coverage: string | null; fee: number; location: string | null; note: string | null };
type Mine = { id: string; org_name: string; fee: number; status: string; scheduled_at: string | null; location: string | null; company_note: string | null; tech_note: string | null; paid: boolean; created_at: string };

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
const LABEL: Record<string, [string, string]> = {
  requested: ["Waiting for the company", "amber"], scheduled: ["Scheduled", "blue"], passed: ["Passed", "green"],
  failed: ["Not a pass", "red"], declined: ["Declined", "red"], cancelled: ["Cancelled", ""],
};

export default async function Evaluate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireUser();
  const [{ data: pos }, { data: ov }, { data: offers }, { data: mine }] = await Promise.all([
    s.supabase.from("av_positions").select("acronym, title").eq("id", id).maybeSingle(),
    s.supabase.rpc("quiz_overview"),
    s.supabase.rpc("evaluation_offer_list", { p_position: id }),
    s.supabase.rpc("my_evaluations", { p_position: id }),
  ]);
  const { data: reqData } = await s.supabase.from("evaluation_requirements").select("id, text, required").eq("position_id", id).is("removed_at", null).order("sort");
  const checklist = (reqData ?? []) as { id: string; text: string; required: boolean }[];
  const me = ((ov ?? []) as { position_id: string; passed_at: string | null; evaluated_at: string | null; evaluated_by: string | null }[]).find((r) => r.position_id === id);
  const list = (offers ?? []) as Offer[];
  const reqs = (mine ?? []) as Mine[];
  const open = reqs.find((r) => r.status === "requested" || r.status === "scheduled");
  const back = `/quiz/${id}/evaluate`;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/quiz" title="Get evaluated">
      <div className="head"><div><h1>{pos ? `${pos.acronym} evaluation` : "Get evaluated"}</h1>
        <p className="sub"><Link href="/quiz">← All quizzes</Link>{pos ? ` · ${pos.title}` : ""}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />

      <section className="box sec">
        <p style={{ margin: 0 }}>A production company tests you hands-on for {pos?.acronym ?? "this position"}. Pass and companies see <span className="chip purple">Evaluated {pos?.acronym}</span> next to your name.</p>
        <p className="small mut" style={{ margin: "8px 0 0" }}>You pay the company&apos;s fee directly (cash, card or transfer, their way); they mark it paid here. When you ask, the company sees your name, email, phone and city so they can set it up.</p>
      </section>

      {checklist.length > 0 && (
        <section className="box sec" data-testid="eval-requirements">
          <div className="bh"><h2>What you&apos;ll be asked to do</h2></div>
          <ol style={{ margin: 0, paddingLeft: 20 }}>{checklist.map((r) => <li key={r.id} style={{ marginBottom: 4 }}>{r.text}{!r.required && <span className="small mut"> (optional)</span>}</li>)}</ol>
          <p className="small mut" style={{ margin: "8px 0 0" }}>The company ticks each item during the evaluation. You pass when every required item is done.</p>
        </section>)}

      {me?.evaluated_at ? <div className="box sec" data-testid="eval-done"><b>You&apos;re evaluated for {pos?.acronym}</b>{me.evaluated_by ? ` by ${me.evaluated_by}` : ""}.</div>
        : !me?.passed_at ? (
          <div className="box sec" data-testid="eval-needs-quiz"><b>Pass the online quiz first.</b> <span className="small mut">Companies only evaluate techs who passed the {pos?.acronym} quiz.</span>
            <div className="row" style={{ marginTop: 10 }}><Link className="btn" href={`/quiz/${id}/study`}>Study</Link><Link className="btn pri" href={`/quiz/${id}`}>Take quiz</Link></div></div>)
        : null}

      {reqs.length > 0 && (
        <section className="box sec" data-testid="eval-mine">
          <div className="bh"><h2>Your evaluations</h2></div>
          <div className="list">{reqs.map((r) => (
            <div key={r.id} className="hrow" data-testid="eval-req" data-status={r.status}>
              <span><b>{r.org_name}</b> · {money(r.fee)} {r.paid ? <span className="chip green">Paid</span> : r.status === "scheduled" || r.status === "requested" ? <span className="chip">Pay the company</span> : null}
                <div className="small mut">{r.scheduled_at ? `${when(r.scheduled_at)}${r.location ? ` · ${r.location}` : ""}` : `Asked ${when(r.created_at)}`}</div>
                {r.company_note && <div className="small">&ldquo;{r.company_note}&rdquo;</div>}</span>
              <span className="row" style={{ gap: 6 }}><span className={`chip ${LABEL[r.status]?.[1] ?? ""}`}>{LABEL[r.status]?.[0] ?? r.status}</span>
                {(r.status === "requested" || r.status === "scheduled") && <form action={cancelEvaluation}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} /><button className="btn sm" data-testid="eval-cancel">Cancel</button></form>}</span>
            </div>))}</div>
        </section>)}

      {!me?.evaluated_at && (
        <section className="box sec" data-testid="eval-offers">
          <div className="bh"><h2>Companies that evaluate {pos?.acronym}</h2><span className="chip">{list.length}</span></div>
          {list.length === 0 ? <div className="empty">No production companies are offering {pos?.acronym} evaluations yet.</div> : (
            <div className="list">{list.map((o) => (
              <div key={o.org_id} className="hrow" data-testid="eval-offer" style={{ alignItems: "flex-start" }}>
                <span style={{ minWidth: 0 }}><b>{o.org_name}</b> · <b>{money(o.fee)}</b>
                  <div className="small mut">{[o.location, o.coverage].filter(Boolean).join(" · ") || "Location set when scheduled"}</div>
                  {o.note && <div className="small">{o.note}</div>}</span>
                {me?.passed_at && !open && (
                  <form action={requestEvaluation} className="row" style={{ gap: 6, flex: "1 1 220px", justifyContent: "flex-end" }}>
                    <input type="hidden" name="org" value={o.org_id} /><input type="hidden" name="position" value={id} /><input type="hidden" name="back" value={back} />
                    <input name="note" placeholder="Days or times that work" maxLength={600} style={{ flex: "1 1 140px", minWidth: 0 }} />
                    <button className="btn sm pri" data-testid="eval-request">Ask to be evaluated</button>
                  </form>)}
              </div>))}</div>)}
          {open && <p className="small mut" style={{ margin: "8px 0 0" }}>You have an evaluation in progress. Cancel it to ask another company.</p>}
        </section>)}
    </Shell>
  );
}
