import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";

type Row = { position_id: string; acronym: string; title: string; department: string; questions: number;
  passed_at: string | null; last_score: number | null; last_total: number | null; last_at: string | null; next_try: string | null;
  evaluated_at: string | null; evaluated_by: string | null; eval_status: string | null; offers: number };

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";

export default async function Quiz({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("quiz_overview");
  const rows = (data ?? []) as Row[];
  const evaluated = rows.filter((r) => r.evaluated_at).length;
  const passed = rows.filter((r) => r.passed_at).length;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/quiz" title="Skills quiz">
      <div className="head"><div><h1>Skills quiz</h1>
        <p className="sub">Study, pass the online quiz to show as <b>Verified</b>, then book a hands-on evaluation with a production company to show as <b>Evaluated</b>.</p></div></div>
      <Flash msg={sp.msg} err={sp.err ?? (error ? error.message : undefined)} />
      <section className="box sec" data-testid="quiz-list">
        <div className="bh"><h2>Positions</h2><span className={`chip ${evaluated ? "purple" : passed ? "green" : "amber"}`}>{evaluated ? `${evaluated} evaluated` : passed ? `${passed} verified` : "Not yet evaluated"}</span></div>
        <p className="small mut" style={{ margin: "0 0 4px" }}>Quiz: 10 questions, pass with 8 or more, retry after 24 hours. Evaluation: a production company tests you in person for a fee.</p>
        {rows.length === 0 ? <div className="empty">No quizzes yet.</div> : rows.map((r) => (
          <div key={r.position_id} className="qz-row" data-testid="quiz-row" data-acronym={r.acronym}>
            <div><b>{r.acronym}</b> · {r.title}
              <div className="small mut">{r.evaluated_at ? `Evaluated by ${r.evaluated_by ?? "a production company"}`
                : r.passed_at ? `Quiz passed ${when(r.passed_at)}${r.eval_status === "scheduled" ? " · evaluation scheduled" : r.eval_status === "requested" ? " · evaluation requested" : ""}`
                : r.last_at ? `Last try: ${r.last_score} of ${r.last_total}` : `${r.department} · ${r.questions} questions`}</div></div>
            <div className="qz-acts">
              <Link className="btn sm" href={`/quiz/${r.position_id}/study`} data-testid="quiz-study">Study</Link>
              {r.passed_at ? <span className="qz-done" data-testid="quiz-verified">Quiz passed ✓</span>
                : r.next_try ? <span className="qz-done wait" data-testid="quiz-wait">Retry {when(r.next_try)}</span>
                : <Link className="btn sm pri" href={`/quiz/${r.position_id}`} data-testid="quiz-take">{r.last_at ? "Try again" : "Take quiz"}</Link>}
              {r.evaluated_at ? <span className="qz-done purple" data-testid="quiz-evaluated">Evaluated ✓</span>
                : <Link className={`btn sm${r.passed_at ? " pri" : ""}`} href={`/quiz/${r.position_id}/evaluate`} data-testid="quiz-evaluate">Get evaluated</Link>}
            </div>
          </div>))}
      </section>
    </Shell>
  );
}
