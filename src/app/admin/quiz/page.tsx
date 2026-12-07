import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";

// MyAVSpace admins: read the quiz question bank with the right answers marked.
type Row = { position_acronym: string; sort: number; prompt: string; options: string[]; answer: number; active: boolean };

export default async function QuizBank() {
  const s = await requireUser();
  const { data: isAdmin } = await s.supabase.rpc("is_pilot_admin");
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/quiz" title="Quiz questions">
      <div className="head"><div><h1>Quiz questions</h1><p className="sub">Draft questions for each position. The right answer is marked ✓. Technicians see the answers in a shuffled order.</p></div></div>
      {c}
    </Shell>);
  if (!isAdmin) return shell(<div className="empty">Only MyAVSpace admins can see the answers.</div>);
  const { data, error } = await s.supabase.rpc("quiz_bank");
  if (error) return shell(<div className="empty">{error.message}</div>);
  const rows = (data ?? []) as Row[];
  const groups = [...new Set(rows.map((r) => r.position_acronym))];
  return shell(<>{groups.map((g) => (
    <section key={g} className="box sec" data-testid="quiz-bank">
      <div className="bh"><h2>{g}</h2><span className="chip">{rows.filter((r) => r.position_acronym === g).length} questions</span></div>
      <ol style={{ margin: 0, paddingLeft: 20 }}>{rows.filter((r) => r.position_acronym === g).map((r) => (
        <li key={r.sort} style={{ marginBottom: 10, opacity: r.active ? 1 : 0.5 }}>{r.prompt}
          <ul className="small" style={{ margin: "4px 0 0", paddingLeft: 18 }}>{r.options.map((o, i) => (
            <li key={i} style={{ fontWeight: i === r.answer ? 700 : 400 }}>{i === r.answer ? "✓ " : ""}{o}</li>))}</ul></li>))}</ol>
    </section>))}</>);
}
