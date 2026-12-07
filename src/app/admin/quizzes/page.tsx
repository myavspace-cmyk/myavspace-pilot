import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import LucideIcon from "@/app/LucideIcon";
import { STATUS_LABEL } from "./labels";

type Row = { position_id: string; acronym: string | null; title: string; department: string; active: boolean; status: string; questions: number;
  per_attempt: number | null; pass_pct: number | null; retry_hours: number | null; current_version: number | null; has_changes: boolean;
  sections: number; requirements: number; attempts: number; verified: number; evaluated: number };

// MyAVSpace admin: every position in the Position Directory (new ones appear on their own) with its quiz status.
export default async function QuizManagement({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data: isAdmin } = await s.supabase.rpc("admin_can", { p_perm: "content" });
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/quizzes" title="Quiz Management">
      <div className="head"><div><h1>Quiz Management</h1><p className="sub">Official skills quizzes, study materials and hands-on requirements for every position. Only MyAVSpace admins can change them.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {c}
    </Shell>);
  if (!isAdmin) return shell(<div className="empty">Only MyAVSpace admins can manage quizzes.</div>);
  const { data, error } = await s.supabase.rpc("admin_quiz_list");
  if (error) return shell(<div className="empty">{error.message}</div>);
  const all = (data ?? []) as Row[];
  const q = (sp.q ?? "").trim().toLowerCase();
  const st = sp.status ?? "";
  const rows = all.filter((r) => (st ? (st === "any" ? r.status !== "none" : r.status === st) : true)
    && (!q || `${r.acronym ?? ""} ${r.title} ${r.department}`.toLowerCase().includes(q)));
  const count = (x: string) => all.filter((r) => r.status === x).length;
  const depts = [...new Set(rows.map((r) => r.department))];

  return shell(<>
    <section className="box sec">
      <div className="qm-bar">
        <div className="row" style={{ gap: 8 }}>
          {[["", `All ${all.length}`], ["any", `With a quiz ${all.length - count("none")}`], ["published", `Published ${count("published")}`], ["draft", `Draft ${count("draft")}`],
            ["unpublished", `Unpublished ${count("unpublished")}`], ["archived", `Archived ${count("archived")}`]].map(([k, label]) => (
            <Link key={k} className={`btn sm${st === k ? " pri" : ""}`} href={`/admin/quizzes?${new URLSearchParams({ ...(k ? { status: k } : {}), ...(q ? { q } : {}) })}`}>{label}</Link>))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <form className="row" style={{ gap: 6 }}>{st && <input type="hidden" name="status" value={st} />}
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Search positions" aria-label="Search positions" style={{ minWidth: 200 }} /><button className="btn sm">Search</button></form>
          <Link className="qz-btn" href="/admin/quizzes/results" style={{ height: 36 }}><LucideIcon name="list-checks" size={16} />Results</Link>
        </div>
      </div>
    </section>
    {rows.length === 0 ? <div className="empty">No positions match.</div> : depts.map((d) => (
      <section key={d} className="box sec">
        <div className="bh"><h2>{d}</h2><span className="chip">{rows.filter((r) => r.department === d).length}</span></div>
        <table className="qm-table"><thead><tr><th>Position</th><th>Status</th><th>Bank</th><th>Rules</th><th>Techs</th><th></th></tr></thead>
          <tbody>{rows.filter((r) => r.department === d).map((r) => (
            <tr key={r.position_id} data-testid="qm-row" data-acronym={r.acronym ?? ""}>
              <td><b>{r.acronym ? `${r.acronym} · ` : ""}{r.title}</b>{!r.active && <span className="chip" style={{ marginLeft: 6 }}>Retired position</span>}</td>
              <td><span className={`qm-status ${r.status}`}>{STATUS_LABEL[r.status] ?? r.status}{r.current_version ? ` · v${r.current_version}` : ""}</span>
                {r.has_changes && <div className="small" style={{ color: "var(--amber)", marginTop: 4 }}>Unpublished changes</div>}</td>
              <td className="small">{r.status === "none" ? "—" : `${r.questions} questions · ${r.sections} study · ${r.requirements} hands-on`}</td>
              <td className="small">{r.status === "none" ? "—" : `${r.per_attempt} per try · ${r.pass_pct}% · ${r.retry_hours} h wait`}</td>
              <td className="small">{r.attempts ? `${r.attempts} attempts · ${r.verified} verified · ${r.evaluated} evaluated` : "—"}</td>
              <td style={{ textAlign: "right" }}><Link className={`qz-btn${r.status === "none" ? " pri" : ""}`} style={{ height: 36 }} href={`/admin/quizzes/${r.position_id}`}>
                <LucideIcon name={r.status === "none" ? "play" : "wrench"} size={16} />{r.status === "none" ? "Create quiz" : "Manage"}</Link></td>
            </tr>))}</tbody></table>
      </section>))}
  </>);
}
