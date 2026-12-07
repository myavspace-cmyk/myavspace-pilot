import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";

type A = { attempt_id: string; user_id: string; tech_name: string | null; tech_email: string | null; acronym: string | null; position_id: string; version: number | null;
  score: number; total: number; passed: boolean; created_at: string };
type H = { profile: { name: string; email: string; city: string | null } | null;
  verified: { acronym: string; at: string }[]; evaluated: { acronym: string; at: string; by: string | null }[]; gear: { acronym: string; at: string }[];
  evaluations: { acronym: string; org: string; status: string; scheduled_at: string | null; fee: number; paid: boolean; at: string }[];
  attempts: { acronym: string; version: number | null; score: number; total: number; passed: boolean; at: string }[] };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

// MyAVSpace admin: every quiz attempt, and one tech's full verification history.
export default async function Results({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data: isAdmin } = await s.supabase.rpc("admin_can", { p_perm: "content" });
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/quizzes" title="Quiz results">
      <div className="head"><div><h1>Quiz results</h1><p className="sub"><Link href="/admin/quizzes">← Quiz Management</Link></p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {c}
    </Shell>);
  if (!isAdmin) return shell(<div className="empty">Only MyAVSpace admins can see results.</div>);
  const isId = (x?: string) => !!x && /^[0-9a-f-]{36}$/i.test(x);

  if (isId(sp.user)) {
    const { data, error } = await s.supabase.rpc("admin_tech_history", { p_user: sp.user });
    if (error) return shell(<div className="empty">{error.message}</div>);
    const h = data as H;
    return shell(<>
      <section className="box sec" data-testid="tech-history">
        <div className="bh"><h2>{h.profile?.name ?? "Technician"}</h2><span className="small mut">{[h.profile?.email, h.profile?.city].filter(Boolean).join(" · ")}</span></div>
        <div className="row" style={{ gap: 6 }}>
          {h.evaluated.map((e) => <span key={`e${e.acronym}`} className="chip purple" title={`by ${e.by ?? "a production company"}, ${when(e.at)}`}>Evaluated {e.acronym}</span>)}
          {h.verified.map((v) => <span key={`v${v.acronym}`} className="chip green" title={when(v.at)}>Verified {v.acronym}</span>)}
          {h.gear.map((g) => <span key={`g${g.acronym}`} className="chip blue" title={when(g.at)}>Gear {g.acronym}</span>)}
          {!h.evaluated.length && !h.verified.length && !h.gear.length && <span className="chip amber">Not yet evaluated</span>}
        </div>
      </section>
      <section className="box sec"><div className="bh"><h2>History</h2></div>
        <table className="qm-table"><thead><tr><th>When (ET)</th><th>What</th><th>Result</th></tr></thead><tbody>
          {[...h.verified.map((v) => ({ at: v.at, what: `${v.acronym} online quiz`, res: <span className="chip green">Verified</span> })),
            ...h.evaluated.map((e) => ({ at: e.at, what: `${e.acronym} hands-on evaluation${e.by ? ` with ${e.by}` : ""}`, res: <span className="chip purple">Evaluated</span> })),
            ...h.gear.map((g) => ({ at: g.at, what: `${g.acronym} gear quiz`, res: <span className="chip blue">Gear badge</span> })),
            ...h.attempts.map((a) => ({ at: a.at, what: `${a.acronym} quiz attempt${a.version ? ` (v${a.version})` : ""}`, res: <span className={`chip ${a.passed ? "green" : ""}`}>{a.score}/{a.total} {a.passed ? "pass" : "not a pass"}</span> })),
            ...h.evaluations.map((r) => ({ at: r.at, what: `${r.acronym} evaluation request to ${r.org} ($${r.fee}${r.paid ? ", paid" : ""})`, res: <span className="chip">{r.status}</span> })),
          ].sort((a, b) => b.at.localeCompare(a.at)).map((x, i) => <tr key={i}><td className="small">{when(x.at)}</td><td>{x.what}</td><td>{x.res}</td></tr>)}
        </tbody></table></section>
      <p><Link className="btn" href="/admin/quizzes/results">All results</Link></p>
    </>);
  }

  const [{ data, error }, { data: list }] = await Promise.all([
    s.supabase.rpc("admin_quiz_results", { p_position: isId(sp.position) ? sp.position : null, p_search: sp.q ?? "" }),
    s.supabase.rpc("admin_quiz_list"),
  ]);
  if (error) return shell(<div className="empty">{error.message}</div>);
  const rows = (data ?? []) as A[];
  const withQuiz = ((list ?? []) as { position_id: string; acronym: string | null; title: string; status: string }[]).filter((p) => p.status !== "none");
  const passed = rows.filter((r) => r.passed).length;
  return shell(<>
    <section className="box sec">
      <form className="row" style={{ gap: 8 }}>
        <select name="position" defaultValue={sp.position ?? ""} aria-label="Position"><option value="">All positions</option>{withQuiz.map((p) => <option key={p.position_id} value={p.position_id}>{p.acronym ?? p.title}</option>)}</select>
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Tech name or email" aria-label="Tech name or email" style={{ minWidth: 200 }} />
        <button className="btn sm">Filter</button>
        <span className="small mut">{rows.length} attempt{rows.length === 1 ? "" : "s"} · {passed} passed{rows.length === 500 ? " · showing the latest 500" : ""}</span>
      </form>
    </section>
    <section className="box sec" data-testid="quiz-results">
      {rows.length === 0 ? <div className="empty">No attempts yet.</div> : (
        <table className="qm-table"><thead><tr><th>When (ET)</th><th>Tech</th><th>Quiz</th><th>Score</th><th></th></tr></thead><tbody>
          {rows.map((r) => (<tr key={r.attempt_id}>
            <td className="small">{when(r.created_at)}</td>
            <td><b>{r.tech_name ?? "Unknown"}</b><div className="small mut">{r.tech_email}</div></td>
            <td>{r.acronym}{r.version ? <span className="small mut"> · v{r.version}</span> : ""}</td>
            <td><span className={`chip ${r.passed ? "green" : ""}`}>{r.score}/{r.total} {r.passed ? "pass" : "not a pass"}</span></td>
            <td style={{ textAlign: "right" }}><Link className="btn sm" href={`/admin/quizzes/results?user=${r.user_id}`}>History</Link></td>
          </tr>))}</tbody></table>)}
    </section>
  </>);
}
