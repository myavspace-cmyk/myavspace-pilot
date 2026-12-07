import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { quizMediaUrl } from "@/app/StudyMedia";
import { gradePreview } from "../../actions";

type Q = { id: string; qtype: string; prompt: string; options: string[]; answer: number; explanation: string | null; image_path: string | null; active: boolean };

// MyAVSpace admin: take the current draft exactly as a tech would. Nothing is recorded.
export default async function Preview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireUser();
  const { data: isAdmin } = await s.supabase.rpc("admin_can", { p_perm: "content" });
  const shell = (title: string, c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/quizzes" title="Preview">
      <div className="head"><div><h1>{title}</h1><p className="sub"><Link href={`/admin/quizzes/${id}`}>← Back to the editor</Link></p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="qm-warn">Preview of the current draft. Nothing is recorded and no badge is given.</div>
      {c}
    </Shell>);
  if (!isAdmin) return shell("Preview", <div className="empty">Only MyAVSpace admins can preview quizzes.</div>);
  const { data, error } = await s.supabase.rpc("admin_quiz_get", { p_position: id });
  if (error) return shell("Preview", <div className="empty">{error.message}</div>);
  const d = data as { position: { acronym: string | null; title: string }; quiz: { per_attempt: number; pass_pct: number } | null; questions: Q[] };
  const title = `Preview: ${d.position.acronym ?? d.position.title} quiz`;
  const bank = d.questions.filter((q) => q.active);
  const per = d.quiz?.per_attempt ?? 10; const pass = d.quiz?.pass_pct ?? 80;

  if (sp.ids && sp.marks) {
    const ids = sp.ids.split(",");
    const score = [...sp.marks].filter((m) => m === "1").length;
    const ok = score * 100 >= ids.length * pass;
    return shell(title, <section className="box sec" data-testid="preview-result">
      <h2 style={{ marginTop: 0 }}>{ok ? "Would pass" : "Would not pass"}: {score} of {ids.length}</h2>
      <p className="small mut">Techs see whether each answer was right and your explanation, but not the right option itself.</p>
      {ids.map((qid, i) => { const q = d.questions.find((x) => x.id === qid); if (!q) return null; return (
        <div key={qid} className="qm-q"><b>{i + 1}. {q.prompt}</b> <span className={`chip ${sp.marks![i] === "1" ? "green" : "red"}`}>{sp.marks![i] === "1" ? "Right" : "Wrong"}</span>
          <div className="small" style={{ marginTop: 4 }}>Right answer (admins only): <b>{q.options[q.answer]}</b></div>
          {q.explanation && <div className="small mut">{q.explanation}</div>}</div>); })}
      <p><Link className="btn" href={`/admin/quizzes/${id}/preview`}>Preview again</Link></p>
    </section>);
  }

  if (bank.length === 0) return shell(title, <div className="empty">Add questions first.</div>);
  const drawn = [...bank].sort(() => Math.random() - 0.5).slice(0, per);
  return shell(title,
    <form action={gradePreview} className="box sec" data-testid="preview-form">
      <input type="hidden" name="position" value={id} /><input type="hidden" name="ids" value={drawn.map((q) => q.id).join(",")} />
      <p className="small mut" style={{ marginTop: 0 }}>{drawn.length} of {bank.length} active questions, drawn at random. Pass with {pass}% or more.{bank.length < per ? ` The bank has fewer than ${per} questions, so it can't be published yet.` : ""}</p>
      {drawn.map((q, n) => {
        const opts = q.options.map((t, i) => ({ i, t }));
        if (q.qtype !== "true_false") opts.sort(() => Math.random() - 0.5);
        return (
          <fieldset key={q.id} className="quiz-q">
            <legend><b>{n + 1}.</b> {q.prompt}</legend>
            {q.image_path && <img className="qm-thumb" src={quizMediaUrl(q.image_path)} alt="" style={{ margin: "4px 0 8px" }} />}
            {opts.map((o) => <label key={o.i} className="quiz-opt"><input type="radio" name={`q_${q.id}`} value={o.i} required /> <span>{o.t}</span></label>)}
          </fieldset>);
      })}
      <button className="btn pri">Check my answers</button>
    </form>);
}
