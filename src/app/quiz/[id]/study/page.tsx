import Link from "next/link";
import Shell, { fmtDate, fmtTime } from "@/app/Shell";
import { requireUser } from "@/lib/session";
import { STUDY_GUIDES } from "@/lib/study-guides";

type Cls = { id: string; title: string; class_date: string; start_time: string; format: string; provider: string | null; price: number };

export default async function Study({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireUser();
  const { data: pos } = await s.supabase.from("av_positions").select("acronym, title").eq("id", id).maybeSingle();
  const guide = pos ? STUDY_GUIDES[pos.acronym] : undefined;
  const today = new Date().toISOString().slice(0, 10);
  const { data: cls } = await s.supabase.from("classes").select("id, title, class_date, start_time, format, provider, price")
    .eq("position_id", id).eq("status", "open").gte("class_date", today).order("class_date").limit(5);
  const classes = (cls ?? []) as Cls[];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/quiz" title="Study guide">
      <div className="head"><div><h1>{pos ? `${pos.acronym} study guide` : "Study guide"}</h1>
        <p className="sub"><Link href="/quiz">← All quizzes</Link>{pos ? ` · ${pos.title}` : ""}</p></div></div>
      {!guide ? <div className="empty">There&apos;s no study guide for this position yet.</div> : <>
        <section className="box sec study" data-testid="study-guide">
          <p style={{ marginTop: 0 }}>{guide.intro}</p>
          <ol className="study-toc small">{guide.sections.map((g, i) => <li key={i}><a href={`#s${i + 1}`}>{g.title}</a></li>)}</ol>
          {guide.sections.map((g, i) => (
            <div key={i} id={`s${i + 1}`} className="study-sec">
              <h3>{i + 1}. {g.title}</h3>
              {g.body.map((p, j) => <p key={j}>{p}</p>)}
              {g.tip && <p className="study-tip"><b>Remember:</b> {g.tip}</p>}
            </div>))}
        </section>
        <section className="box sec" data-testid="study-classes">
          <div className="bh"><h2>Live prep classes</h2></div>
          {classes.length === 0 ? <p className="small mut" style={{ margin: 0 }}>No live {pos?.acronym} classes are scheduled right now. Check <Link href="/classes">Classes</Link> later.</p> : (
            <div className="list">{classes.map((c) => (
              <div key={c.id} className="hrow"><span><b>{c.title}</b><div className="small mut">{fmtDate(c.class_date)} · {fmtTime(c.start_time)} · {c.format === "online" ? "Online" : "In person"}{c.provider ? ` · ${c.provider}` : ""}{c.price > 0 ? ` · $${c.price}` : " · Free"}</div></span>
                <Link className="btn sm" href="/classes">See class</Link></div>))}</div>)}
        </section>
        <div className="row" style={{ marginBottom: 24 }}><Link className="btn pri" href={`/quiz/${id}`} data-testid="study-take">I&apos;m ready: take the quiz</Link></div>
      </>}
    </Shell>
  );
}
