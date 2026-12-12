import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell, { fmtDate, fmtTime } from "@/app/Shell";
import { requireUser } from "@/lib/session";
import StudyMedia, { type Media } from "@/app/StudyMedia";

type Cls = { id: string; title: string; class_date: string; start_time: string; format: string; provider: string | null; price: number };
type Sec = { id: string; title: string; body: string | null; tip: string | null };

// Study materials come from Quiz Management (MyAVSpace admins edit them there).
export default async function Study({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireUser();
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: pos }, { data: qz }, { data: secs }, { data: media }, { data: cls }] = await Promise.all([
    s.supabase.from("av_positions").select("acronym, title").eq("id", id).maybeSingle(),
    s.supabase.from("quizzes").select("intro, status").eq("position_id", id).maybeSingle(),
    s.supabase.from("study_sections").select("id, title, body, tip").eq("position_id", id).order("sort"),
    s.supabase.from("study_media").select("id, kind, title, path, url, section_id").eq("position_id", id).order("sort"),
    s.supabase.from("classes").select("id, title, class_date, start_time, format, provider, price").eq("position_id", id).eq("status", "open").gte("class_date", today).order("class_date").limit(5),
  ]);
  const sections = (secs ?? []) as Sec[];
  const mats = (media ?? []) as Media[];
  const classes = (cls ?? []) as Cls[];
  const label = pos?.acronym ?? pos?.title ?? "";
  const has = sections.length > 0 || mats.length > 0;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/quiz" title="Study guide">
      <div className="head"><div><h1>{pos ? `${label} study guide` : "Study guide"}</h1>
        <p className="sub"><Link href="/quiz">← All quizzes</Link>{pos?.acronym ? ` · ${pos.title}` : ""}</p></div></div>
      {!has || !qz ? <div className="empty">There&apos;s no study guide for this position yet.</div> : <>
        <section className="box sec study" data-testid="study-guide">
          {qz.intro && <p style={{ marginTop: 0 }}>{qz.intro}</p>}
          {mats.filter((m) => !m.section_id).map((m) => <StudyMedia key={m.id} m={m} />)}
          {sections.length > 1 && <ol className="study-toc small">{sections.map((g, i) => <li key={g.id}><a href={`#s${i + 1}`}>{g.title}</a></li>)}</ol>}
          {sections.map((g, i) => (
            <div key={g.id} id={`s${i + 1}`} className="study-sec">
              <h3>{i + 1}. {g.title}</h3>
              {(g.body ?? "").split(/\n\s*\n/).filter((x) => x.trim()).map((p, j) => <p key={j} style={{ whiteSpace: "pre-line" }}>{p}</p>)}
              {mats.filter((m) => m.section_id === g.id).map((m) => <StudyMedia key={m.id} m={m} />)}
              {g.tip && <p className="study-tip"><b>Remember:</b> {g.tip}</p>}
            </div>))}
        </section>
        <section className="box sec" data-testid="study-classes">
          <div className="bh"><h2>Live prep classes</h2></div>
          {classes.length === 0 ? <p className="small mut" style={{ margin: 0 }}>No live {label} classes are scheduled right now. Check <Link href="/classes">Classes</Link> later.</p> : (
            <div className="list">{classes.map((c) => (
              <div key={c.id} className="hrow"><span><b>{c.title}</b><div className="small mut">{fmtDate(c.class_date)} · {fmtTime(c.start_time)} · {c.format === "online" ? "Online" : "In person"}{c.provider ? ` · ${c.provider}` : ""}{c.price > 0 ? ` · $${c.price}` : " · Free"}</div></span>
                <Link className="btn sm" href="/classes">See class</Link></div>))}</div>)}
        </section>
        {qz.status === "published" && <div className="row" style={{ marginBottom: 24 }}><Link className="btn pri" href={`/quiz/${id}`} data-testid="study-take">I&apos;m ready: take the quiz</Link></div>}
      </>}
    </Shell>
  );
}
