import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";

type Row = { position_id: string; acronym: string; title: string; department: string; questions: number;
  passed_at: string | null; last_score: number | null; last_total: number | null; last_at: string | null; next_try: string | null };

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";

export default async function Quiz({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("quiz_overview");
  const rows = (data ?? []) as Row[];
  const passed = rows.filter((r) => r.passed_at).length;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/quiz" title="Skills quiz">
      <div className="head"><div><h1>Skills quiz</h1>
        <p className="sub">Pass a position&apos;s quiz to show as verified for it. Companies see &quot;Not yet evaluated&quot; until you pass at least one.</p></div></div>
      <Flash msg={sp.msg} err={sp.err ?? (error ? error.message : undefined)} />
      <section className="box sec" data-testid="quiz-list">
        <div className="bh"><h2>Positions</h2><span className={`chip ${passed ? "green" : "amber"}`}>{passed ? `${passed} verified` : "Not yet evaluated"}</span></div>
        <p className="small mut" style={{ margin: "0 0 10px" }}>Read the study guide first. 10 questions each. Pass with 8 or more. If you don&apos;t pass, you can try again after 24 hours.</p>
        {rows.length === 0 ? <div className="empty">No quizzes yet.</div> : (
          <div className="list">{rows.map((r) => (
            <div key={r.position_id} className="hrow" data-testid="quiz-row" data-acronym={r.acronym}>
              <span><b>{r.acronym}</b> · {r.title}
                <div className="small mut">{r.passed_at ? `Passed ${when(r.passed_at)}`
                  : r.last_at ? `Last try: ${r.last_score} of ${r.last_total}` : `${r.department} · ${r.questions} questions`}</div></span>
              <span>{r.passed_at ? <span className="chip green" data-testid="quiz-verified">Verified</span>
                : r.next_try ? <span className="small mut" data-testid="quiz-wait">Try again {when(r.next_try)}</span>
                : <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}><Link className="btn sm" href={`/quiz/${r.position_id}/study`} data-testid="quiz-study">Study</Link>
                  <Link className="btn sm pri" href={`/quiz/${r.position_id}`} data-testid="quiz-take">{r.last_at ? "Try again" : "Take quiz"}</Link></span>}</span>
            </div>))}</div>)}
      </section>
    </Shell>
  );
}
