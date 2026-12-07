import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { submitQuiz } from "../actions";

type Q = { id: string; prompt: string; options: { i: number; t: string }[] };

export default async function TakeQuiz({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireUser();
  const { data: pos } = await s.supabase.from("av_positions").select("acronym, title").eq("id", id).maybeSingle();
  const name = pos ? `${pos.acronym} · ${pos.title}` : "Quiz";
  const shell = (body: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/quiz" title="Skills quiz">
      <div className="head"><div><h1>{name}</h1><p className="sub"><Link href="/quiz">← All quizzes</Link></p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {body}
    </Shell>
  );

  // Result screen after submitting
  if (sp.score && sp.total) {
    const ok = sp.passed === "1";
    return shell(
      <section className="box sec" data-testid="quiz-result">
        <h2 style={{ marginTop: 0 }}>{ok ? "You passed" : "Not this time"}</h2>
        <p data-testid="quiz-score">You got <b>{sp.score} of {sp.total}</b> right.</p>
        <p className="small mut">{ok ? `You now show as verified for ${pos?.acronym ?? "this position"}. Companies see it next to your name.`
          : "You need 8 or more to pass. You can try again in 24 hours. The questions and answers come in a different order each time."}</p>
        {!ok && <p><Link className="btn" href={`/quiz/${id}/study`}>Read the study guide</Link></p>}
        <Link className="btn" href="/quiz">Back to quizzes</Link>
      </section>);
  }

  const { data, error } = await s.supabase.rpc("quiz_start", { p_position: id });
  if (error) return shell(<div className="empty" data-testid="quiz-blocked">{error.message}</div>);
  const qs = (data ?? []) as Q[];
  return shell(
    <form action={submitQuiz} className="box sec" data-testid="quiz-form">
      <input type="hidden" name="position" value={id} />
      <p className="small mut" style={{ marginTop: 0 }}>{qs.length} questions. Pick one answer for each. Pass with 8 or more. Not ready? <Link href={`/quiz/${id}/study`}>Read the study guide first</Link>.</p>
      {qs.map((q, n) => (
        <fieldset key={q.id} className="quiz-q" data-testid="quiz-q">
          <legend><b>{n + 1}.</b> {q.prompt}</legend>
          {q.options.map((o) => (
            <label key={o.i} className="quiz-opt"><input type="radio" name={`q_${q.id}`} value={o.i} required /> <span>{o.t}</span></label>
          ))}
        </fieldset>
      ))}
      <button className="btn pri" data-testid="quiz-submit">Submit answers</button>
    </form>);
}
