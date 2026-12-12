import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import LucideIcon from "@/app/LucideIcon";

type Row = { position_id: string; acronym: string; title: string; department: string; questions: number;
  passed_at: string | null; last_score: number | null; last_total: number | null; last_at: string | null; next_try: string | null;
  evaluated_at: string | null; evaluated_by: string | null; eval_status: string | null; offers: number };

// Position icon by department (Audio, Video, Lighting, General AV & Breakout)
const posIcon = (dept: string) => /audio/i.test(dept) ? "headphones" : /video/i.test(dept) ? "video" : /light/i.test(dept) ? "lightbulb" : /general|breakout/i.test(dept) ? "presentation" : "award";
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";

export default async function Quiz({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const [{ data, error }, { data: gs }] = await Promise.all([s.supabase.rpc("quiz_overview"), s.supabase.rpc("gear_status")]);
  const gear = new Map(((gs ?? []) as { position_id: string; items: number; questions: number; passed_at: string | null; next_try: string | null; last_total: number | null; can_run: number }[]).map((g) => [g.position_id, g]));
  const rows = (data ?? []) as Row[];
  const evaluated = rows.filter((r) => r.evaluated_at).length;
  const passed = rows.filter((r) => r.passed_at).length;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/quiz" title="Skills quiz">
      <div className="head"><div><h1>Skills quiz</h1>
        <p className="sub">Study, pass the online quiz to show as <b>Verified</b>, then book a hands-on evaluation with a production company to show as <b>Evaluated</b>.</p></div></div>
      <Flash msg={sp.msg} err={sp.err ?? (error ? error.message : undefined)} />
      <section className="box sec qz-list" data-testid="quiz-list">
        <div className="bh"><h2>Positions</h2>
          {evaluated > 0 && <span className="qz-badge purple" data-testid="quiz-evaluated-count"><LucideIcon name="award" size={16} />{evaluated} evaluated</span>}
          <span className={`qz-badge ${passed ? "" : "none"}`} data-testid="quiz-verified-count"><LucideIcon name={passed ? "circle-check" : "clock"} size={16} />{passed ? `${passed} verified` : "Not yet evaluated"}</span></div>
        <p className="small mut" style={{ margin: "0 0 4px" }}>Quiz: questions drawn at random from a bank; the pass mark shows when you start. Evaluation: a production company tests you in person for a fee.</p>
        {rows.length === 0 ? <div className="empty">No quizzes yet.</div> : rows.map((r) => (
          <div key={r.position_id} className="qz-row" data-testid="quiz-row" data-acronym={r.acronym}>
            <div className="qz-info">
              <span className="qz-ico"><LucideIcon name={posIcon(r.department)} size={24} /></span>
              <div style={{ minWidth: 0 }}><div className="qz-name">{r.acronym} · {r.title}</div>
                <div className="qz-sub">{r.evaluated_at ? `Evaluated by ${r.evaluated_by ?? "a production company"}`
                  : r.passed_at ? `Quiz passed ${when(r.passed_at)}${r.eval_status === "scheduled" ? " · evaluation scheduled" : r.eval_status === "requested" ? " · evaluation requested" : ""}`
                  : r.last_at ? `${r.department} · last try ${r.last_score} of ${r.last_total}` : `${r.department} · ${r.questions} questions`}</div></div>
            </div>
            <div className="qz-acts">
              <Link className="qz-btn" href={`/quiz/${r.position_id}/study`} data-testid="quiz-study"><LucideIcon name="book-open" />Study</Link>
              {r.passed_at ? <span className="qz-btn done" data-testid="quiz-verified"><LucideIcon name="circle-check" />Quiz passed</span>
                : r.next_try ? <span className="qz-btn wait" data-testid="quiz-wait"><LucideIcon name="clock" />Retry {when(r.next_try)}</span>
                : <Link className="qz-btn pri" href={`/quiz/${r.position_id}`} data-testid="quiz-take"><LucideIcon name="play" />{r.last_at ? "Try again" : "Take quiz"}</Link>}
              {r.evaluated_at ? <span className="qz-btn evald" data-testid="quiz-evaluated"><LucideIcon name="award" />Evaluated</span>
                : <Link className="qz-btn" href={`/quiz/${r.position_id}/evaluate`} data-testid="quiz-evaluate"><LucideIcon name="clipboard-check" />Get evaluated</Link>}
            </div>
            {(() => { const g = gear.get(r.position_id); if (!g) return null; return (
              <div className="qz-gear" data-testid="quiz-gear">
                <span className="qz-gear-lbl"><LucideIcon name="package" size={16} />Gear · {g.items} item{g.items === 1 ? "" : "s"}{g.can_run ? ` · you run ${g.can_run}` : ""}</span>
                <Link href={`/quiz/${r.position_id}/gear`} data-testid="quiz-gear-list"><LucideIcon name="list-checks" size={15} />Gear list</Link>
                {g.passed_at ? <span className="qz-gear-ok"><LucideIcon name="circle-check" size={15} />Gear quiz passed</span>
                  : g.next_try ? <span className="mut"><LucideIcon name="clock" size={15} />Gear quiz retry {when(g.next_try)}</span>
                  : g.questions >= 5 ? <Link href={`/quiz/${r.position_id}/gear/quiz`} data-testid="quiz-gear-quiz"><LucideIcon name="play" size={15} />{g.last_total ? "Retry gear quiz" : "Gear quiz"}</Link>
                  : <span className="mut">Gear quiz coming soon</span>}
              </div>); })()}
          </div>))}
      </section>
    </Shell>
  );
}
