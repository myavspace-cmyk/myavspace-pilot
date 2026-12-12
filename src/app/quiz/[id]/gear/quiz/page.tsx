import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { submitGearQuiz } from "@/app/quiz/gear-actions";

type Q = { session_id: string; id: string; prompt: string; options: { i: number; t: string }[] };

export default async function GearQuiz({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireUser();
  const { data: pos } = await s.supabase.from("av_positions").select("acronym, title").eq("id", id).maybeSingle();
  const shell = (body: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/quiz" title="Gear quiz">
      <div className="head"><div><h1>{pos ? `${pos.acronym} gear quiz` : "Gear quiz"}</h1><p className="sub"><Link href={`/quiz/${id}/gear`}>← {pos?.acronym ?? ""} gear list</Link></p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {body}
    </Shell>);

  if (sp.score && sp.total) {
    const ok = sp.passed === "1";
    return shell(
      <section className="box sec" data-testid="gear-quiz-result">
        <h2 style={{ marginTop: 0 }}>{ok ? "You passed" : "Not this time"}</h2>
        <p>You got <b>{sp.score} of {sp.total}</b> right.</p>
        <p className="small mut">{ok ? `You now have the ${pos?.acronym ?? ""} Gear badge. Companies see it next to your name.`
          : "You need 80% to pass. Read through the gear list and try again in 24 hours. You'll get a fresh mix of questions."}</p>
        <Link className="btn" href={`/quiz/${id}/gear`}>Back to the gear list</Link>
      </section>);
  }

  const { data, error } = await s.supabase.rpc("gear_quiz_start", { p_position: id });
  if (error) return shell(<div className="empty" data-testid="gear-quiz-blocked">{error.message}</div>);
  const qs = (data ?? []) as Q[];
  return shell(
    <form action={submitGearQuiz} className="box sec" data-testid="gear-quiz-form">
      <input type="hidden" name="position" value={id} /><input type="hidden" name="session" value={qs[0]?.session_id ?? ""} />
      <p className="small mut" style={{ marginTop: 0 }}>{qs.length} questions about the gear on the {pos?.acronym} list. Pass with 80% or more.</p>
      {qs.map((q, n) => (
        <fieldset key={q.id} className="quiz-q">
          <legend><b>{n + 1}.</b> {q.prompt}</legend>
          {q.options.map((o) => <label key={o.i} className="quiz-opt"><input type="radio" name={`q_${q.id}`} value={o.i} required /> <span>{o.t}</span></label>)}
        </fieldset>))}
      <button className="btn pri" data-testid="gear-quiz-submit">Submit answers</button>
    </form>);
}
