import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { quizMediaUrl } from "@/app/StudyMedia";
import { submitQuiz } from "../actions";

type Q = { session_id: string; id: string; prompt: string; options: { i: number; t: string }[]; qtype: string; image_path: string | null };
type R = { n: number; prompt: string; correct: boolean; explanation: string | null };

export default async function TakeQuiz({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireUser();
  const [{ data: pos }, { data: ov }] = await Promise.all([
    s.supabase.from("av_positions").select("acronym, title").eq("id", id).maybeSingle(),
    s.supabase.rpc("quiz_overview"),
  ]);
  const live = ((ov ?? []) as { position_id: string; pass_pct: number; questions: number }[]).find((x) => x.position_id === id);
  const pass = live?.pass_pct ?? 80;
  const name = pos ? `${pos.acronym ?? ""}${pos.acronym ? " · " : ""}${pos.title}` : "Quiz";
  const shell = (body: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/quiz" title="Skills quiz">
      <div className="head"><div><h1>{name}</h1><p className="sub"><Link href="/quiz">← All quizzes</Link></p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {body}
    </Shell>
  );

  // Result screen after submitting: score, then which were right with the admin's explanations.
  if (sp.score && sp.total) {
    const ok = sp.passed === "1";
    let review: R[] = [];
    if (sp.session && sp.a) {
      try {
        const answers = JSON.parse(Buffer.from(sp.a, "base64url").toString("utf8")) as Record<string, number>;
        const { data } = await s.supabase.rpc("quiz_session_review", { p_session: sp.session, p_answers: answers });
        review = (data ?? []) as R[];
      } catch { review = []; }
    }
    return shell(<>
      <section className="box sec" data-testid="quiz-result">
        <h2 style={{ marginTop: 0 }}>{ok ? "You passed" : "Not this time"}</h2>
        <p data-testid="quiz-score">You got <b>{sp.score} of {sp.total}</b> right.</p>
        <p className="small mut">{ok ? `You now show as verified for ${pos?.acronym ?? "this position"}. Companies see it next to your name.`
          : `You need ${pass}% to pass. Read the study guide and try again after the wait. You'll get a fresh mix of questions.`}</p>
        <div className="row" style={{ gap: 8 }}>{!ok && <Link className="btn" href={`/quiz/${id}/study`}>Read the study guide</Link>}<Link className="btn" href="/quiz">Back to quizzes</Link></div>
      </section>
      {review.length > 0 && (
        <section className="box sec" data-testid="quiz-review">
          <div className="bh"><h2>Your answers</h2></div>
          {review.map((r) => (
            <div key={r.n} className="qm-q"><b>{r.n}. {r.prompt}</b> <span className={`chip ${r.correct ? "green" : "red"}`}>{r.correct ? "Right" : "Wrong"}</span>
              {r.explanation && <div className="small mut" style={{ marginTop: 4 }}>{r.explanation}</div>}</div>))}
        </section>)}
    </>);
  }

  const { data, error } = await s.supabase.rpc("quiz_start", { p_position: id });
  if (error) return shell(<div className="empty" data-testid="quiz-blocked">{error.message}</div>);
  const qs = (data ?? []) as Q[];
  return shell(
    <form action={submitQuiz} className="box sec" data-testid="quiz-form">
      <input type="hidden" name="position" value={id} /><input type="hidden" name="session" value={qs[0]?.session_id ?? ""} />
      <p className="small mut" style={{ marginTop: 0 }}>{qs.length} questions. Pick one answer for each. Pass with {pass}% or more. Not ready? <Link href={`/quiz/${id}/study`}>Read the study guide first</Link>.</p>
      {qs.map((q, n) => (
        <fieldset key={q.id} className="quiz-q" data-testid="quiz-q">
          <legend><b>{n + 1}.</b> {q.prompt}</legend>
          {q.image_path && <img className="qm-thumb" src={quizMediaUrl(q.image_path)} alt="" style={{ margin: "4px 0 8px" }} />}
          {q.options.map((o) => (
            <label key={o.i} className="quiz-opt"><input type="radio" name={`q_${q.id}`} value={o.i} required /> <span>{o.t}</span></label>
          ))}
        </fieldset>
      ))}
      <button className="btn pri" data-testid="quiz-submit">Submit answers</button>
    </form>);
}
