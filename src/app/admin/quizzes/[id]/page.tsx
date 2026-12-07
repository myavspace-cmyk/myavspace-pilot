import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import LucideIcon from "@/app/LucideIcon";
import StudyMedia, { quizMediaUrl, type Media } from "@/app/StudyMedia";
import MediaUploader from "../MediaUploader";
import { STATUS_LABEL } from "../labels";
import { addMedia, moveItem, removeMedia, removeQuestion, removeRequirement, removeSection, saveQuestion, saveRequirement, saveSection, saveSettings, setStatus } from "../actions";

type Q = { id: string; qtype: "multiple_choice" | "true_false"; prompt: string; options: string[]; answer: number; explanation: string | null; image_path: string | null; active: boolean };
type Sec = { id: string; title: string; body: string | null; tip: string | null };
type Req = { id: string; text: string; required: boolean };
type Ver = { version: number; published_at: string; by: string | null; questions: number; settings: { per_attempt: number; pass_pct: number; retry_hours: number } };
type Data = { position: { id: string; acronym: string | null; title: string; department: string; active: boolean } | null;
  quiz: { status: string; per_attempt: number; pass_pct: number; retry_hours: number; intro: string | null; current_version: number | null } | null;
  has_changes: boolean | null; questions: Q[]; sections: Sec[]; media: Media[]; requirements: Req[]; versions: Ver[] };

const TABS = [["questions", "Questions"], ["settings", "Settings"], ["study", "Study materials"], ["evaluation", "Hands-on"], ["versions", "Versions"]] as const;
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";

export default async function EditQuiz({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "questions";
  const s = await requireUser();
  const { data: isAdmin } = await s.supabase.rpc("admin_can", { p_perm: "content" });
  const shell = (title: string, c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/quizzes" title="Quiz Management">
      <div className="head"><div><h1>{title}</h1><p className="sub"><Link href="/admin/quizzes">← Quiz Management</Link></p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {c}
    </Shell>);
  if (!isAdmin) return shell("Quiz", <div className="empty">Only MyAVSpace admins can manage quizzes.</div>);
  const { data, error } = await s.supabase.rpc("admin_quiz_get", { p_position: id });
  if (error || !(data as Data)?.position) return shell("Quiz", <div className="empty">{error?.message ?? "Position not found."}</div>);
  const d = data as Data;
  const p = d.position!;
  const qz = d.quiz;
  const status = qz?.status ?? "none";
  const name = `${p.acronym ? `${p.acronym} · ` : ""}${p.title}`;
  const active = d.questions.filter((q) => q.active).length;
  const perAttempt = qz?.per_attempt ?? 10;
  const H = ({ k, children }: { k: string; children: React.ReactNode }) => <input type="hidden" name={k} value={String(children)} />;
  const Move = ({ kind, itemId }: { kind: string; itemId: string }) => (
    <span className="qm-mini">{[[-1, "↑", "Move up"], [1, "↓", "Move down"]].map(([dir, sym, label]) => (
      <form key={String(dir)} action={moveItem}><H k="position">{id}</H><H k="tab">{tab}</H><H k="kind">{kind}</H><H k="id">{itemId}</H><H k="dir">{dir}</H>
        <button className="btn sm" aria-label={String(label)} title={String(label)}>{sym}</button></form>))}</span>);

  const QuestionForm = ({ q }: { q?: Q }) => (
    <form action={saveQuestion} className="form qm-qform" style={{ marginTop: 10 }}>
      <H k="position">{id}</H>{q && <H k="id">{q.id}</H>}
      <fieldset className="f full" style={{ border: 0, padding: 0, margin: 0 }}><legend className="small" style={{ fontWeight: 600 }}>Type</legend>
        <div className="row" style={{ gap: 14 }}>
          <label className="row small" style={{ gap: 6, fontWeight: 500 }}><input type="radio" name="qtype" value="multiple_choice" defaultChecked={!q || q.qtype === "multiple_choice"} style={{ width: "auto" }} />Multiple choice</label>
          <label className="row small" style={{ gap: 6, fontWeight: 500 }}><input type="radio" name="qtype" value="true_false" defaultChecked={q?.qtype === "true_false"} style={{ width: "auto" }} />True or false</label>
        </div></fieldset>
      <label className="f full">Question<textarea name="prompt" rows={2} maxLength={500} required defaultValue={q?.prompt} placeholder="Ask one clear thing" /></label>
      <div className="f full qm-mc">
        <div className="small" style={{ fontWeight: 600, marginBottom: 4 }}>Answers <span className="mut" style={{ fontWeight: 400 }}>(2 to 6; pick the circle next to the right one. Techs see them shuffled.)</span></div>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="row" style={{ gap: 8, marginBottom: 6, flexWrap: "nowrap" }}>
            <input type="radio" name="answer" value={i} defaultChecked={q?.qtype !== "true_false" ? (q ? q.answer === i : i === 0) : i === 0} aria-label={`Answer ${String.fromCharCode(65 + i)} is right`} style={{ width: "auto", flex: "none" }} />
            <input name={`opt${i}`} maxLength={300} defaultValue={q?.qtype === "multiple_choice" ? q.options[i] ?? "" : ""} placeholder={`Answer ${String.fromCharCode(65 + i)}${i > 1 ? " (optional)" : ""}`} aria-label={`Answer ${String.fromCharCode(65 + i)}`} />
          </div>))}
      </div>
      <fieldset className="f full qm-tf" style={{ border: 0, padding: 0, margin: 0 }}><legend className="small" style={{ fontWeight: 600 }}>Right answer</legend>
        <div className="row" style={{ gap: 14 }}>{["True", "False"].map((t, i) => (
          <label key={t} className="row small" style={{ gap: 6, fontWeight: 500 }}><input type="radio" name="tf_answer" value={i} defaultChecked={q?.qtype === "true_false" ? q.answer === i : i === 0} style={{ width: "auto" }} />{t}</label>))}</div></fieldset>
      <label className="f full">Explanation <span className="small mut" style={{ fontWeight: 400 }}>(shown to techs after they submit; don&apos;t give away the exact answer)</span>
        <textarea name="explanation" rows={2} maxLength={1500} defaultValue={q?.explanation ?? ""} /></label>
      <label className="f">Image or diagram (optional)<input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif" /></label>
      {q?.image_path && <label className="f row small" style={{ gap: 6, alignSelf: "end" }}><input type="checkbox" name="clear_image" value="1" style={{ width: "auto" }} />Remove current image</label>}
      <label className="f row small" style={{ gap: 6, alignSelf: "end" }}><input type="checkbox" name="active" value="1" defaultChecked={q ? q.active : true} style={{ width: "auto" }} />In the bank (uncheck to pause)</label>
      <div className="row full" style={{ gap: 8 }}><button className="btn pri sm">{q ? "Save question" : "Add question"}</button></div>
    </form>);

  return shell(name, <>
    <section className="box sec">
      <div className="qm-bar">
        <div className="row" style={{ gap: 10 }}>
          <span className={`qm-status ${status}`} data-testid="qm-status">{STATUS_LABEL[status] ?? status}{qz?.current_version ? ` · live version ${qz.current_version}` : ""}</span>
          <span className="small mut">{p.department} · {active} active question{active === 1 ? "" : "s"} · {perAttempt} per attempt · pass {qz?.pass_pct ?? 80}% · {qz?.retry_hours ?? 24} h wait</span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Link className="qz-btn" style={{ height: 38 }} href={`/admin/quizzes/${id}/preview`} data-testid="qm-preview"><LucideIcon name="play" size={16} />Preview</Link>
          {(status !== "published" || d.has_changes) && status !== "archived" && (
            <form action={setStatus}><H k="position">{id}</H><H k="action">publish</H><H k="tab">{tab}</H>
              <button className="qz-btn pri" style={{ height: 38 }} data-testid="qm-publish"><LucideIcon name="circle-check" size={16} />{status === "published" ? "Publish changes" : "Publish"}</button></form>)}
          {status === "published" && <form action={setStatus}><H k="position">{id}</H><H k="action">unpublish</H><H k="tab">{tab}</H><button className="btn sm" style={{ height: 38 }}>Unpublish</button></form>}
          {status !== "archived" && status !== "none" && <form action={setStatus}><H k="position">{id}</H><H k="action">archive</H><H k="tab">{tab}</H><button className="btn sm" style={{ height: 38 }}>Archive</button></form>}
          {status === "archived" && <form action={setStatus}><H k="position">{id}</H><H k="action">restore</H><H k="tab">{tab}</H><button className="btn sm" style={{ height: 38 }}>Restore</button></form>}
        </div>
      </div>
      <p className="small mut" style={{ margin: "10px 0 0" }}>Edits are saved as a draft right away. Techs only see them after you publish, which locks a new version. Past results and badges never change.</p>
    </section>
    {d.has_changes && <div className="qm-warn" data-testid="qm-has-changes">You have changes that techs don&apos;t see yet. Preview, then press <b>Publish changes</b>.</div>}
    {status === "none" && <div className="qm-warn">This position has no quiz yet. Add questions below (at least {perAttempt}), then publish.</div>}

    <nav className="qm-tabs" aria-label="Quiz sections">{TABS.map(([k, label]) => (
      <a key={k} href={`/admin/quizzes/${id}?tab=${k}`} aria-current={tab === k ? "page" : undefined}>{label}{k === "questions" ? ` (${d.questions.length})` : k === "study" ? ` (${d.sections.length})` : k === "evaluation" ? ` (${d.requirements.length})` : ""}</a>))}</nav>

    {tab === "questions" && <>
      <section className="box sec" data-testid="qm-bank">
        <div className="bh"><h2>Question bank</h2><span className="chip">{active} active</span></div>
        <p className="small mut" style={{ margin: "0 0 6px" }}>Each attempt draws {perAttempt} at random from the active questions{active < perAttempt ? `. Add ${perAttempt - active} more before publishing, or lower questions per attempt in Settings` : ""}.</p>
        {d.questions.length === 0 ? <div className="empty">No questions yet.</div> : d.questions.map((q, n) => (
          <div key={q.id} id={`q-${q.id}`} className="qm-q" data-testid="qm-question" style={{ opacity: q.active ? 1 : 0.6 }}>
            <div className="qm-q-head">
              <span className="qm-n">{n + 1}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div><b>{q.prompt}</b> <span className="chip">{q.qtype === "true_false" ? "True / false" : "Multiple choice"}</span>{!q.active && <span className="chip" style={{ marginLeft: 4 }}>Paused</span>}</div>
                <ul className="qm-opts small">{q.options.map((o, i) => <li key={i} className={i === q.answer ? "ok" : ""}>{i === q.answer ? "✓ " : ""}{o}</li>)}</ul>
                {q.explanation && <div className="small mut" style={{ marginTop: 4 }}>Explanation: {q.explanation}</div>}
                {q.image_path && <img className="qm-thumb" src={quizMediaUrl(q.image_path)} alt="" />}
              </div>
              <Move kind="question" itemId={q.id} />
            </div>
            <details style={{ marginTop: 6 }}><summary className="small" style={{ cursor: "pointer" }}>Edit</summary>
              <QuestionForm q={q} />
              <form action={removeQuestion} style={{ marginTop: 8 }}><H k="position">{id}</H><H k="id">{q.id}</H><button className="btn sm">Remove from bank</button></form>
            </details>
          </div>))}
      </section>
      <details className="box sec" open={d.questions.length === 0} data-testid="qm-add-question"><summary style={{ cursor: "pointer" }}><b>+ Add a question</b></summary><QuestionForm /></details>
    </>}

    {tab === "settings" && (
      <section className="box sec">
        <div className="bh"><h2>Quiz settings</h2></div>
        <form action={saveSettings} className="form"><H k="position">{id}</H>
          <label className="f short">Questions per attempt<input name="per_attempt" type="number" min={1} max={50} defaultValue={qz?.per_attempt ?? 10} required /></label>
          <label className="f short">Passing score (%)<input name="pass_pct" type="number" min={50} max={100} defaultValue={qz?.pass_pct ?? 80} required /></label>
          <label className="f short">Wait after a fail (hours)<input name="retry_hours" type="number" min={0} max={720} defaultValue={qz?.retry_hours ?? 24} required /></label>
          <label className="f full">Introduction <span className="small mut" style={{ fontWeight: 400 }}>(top of the study guide)</span><textarea name="intro" rows={3} maxLength={1500} defaultValue={qz?.intro ?? ""} /></label>
          <div className="row full"><button className="btn pri sm">Save settings</button><span className="small mut">Defaults: 10 questions, 80%, 24 hours. Changes go live when you publish.</span></div>
        </form>
      </section>)}

    {tab === "study" && <>
      {d.media.filter((m) => !m.section_id).length > 0 && (
        <section className="box sec"><div className="bh"><h2>Top of the guide</h2></div>
          {d.media.filter((m) => !m.section_id).map((m) => <MediaRow key={m.id} m={m} id={id} Move={Move} />)}</section>)}
      {d.sections.map((sec, n) => (
        <section key={sec.id} id={`s-${sec.id}`} className="box sec" data-testid="qm-section">
          <div className="qm-q-head"><span className="qm-n">{n + 1}</span><div style={{ flex: 1, minWidth: 0 }}><b>{sec.title}</b>
            {sec.body && <p className="small" style={{ margin: "4px 0 0", whiteSpace: "pre-line" }}>{sec.body}</p>}
            {sec.tip && <p className="small study-tip" style={{ margin: "6px 0 0" }}><b>Remember:</b> {sec.tip}</p>}</div><Move kind="section" itemId={sec.id} /></div>
          {d.media.filter((m) => m.section_id === sec.id).map((m) => <MediaRow key={m.id} m={m} id={id} Move={Move} />)}
          <details style={{ marginTop: 8 }}><summary className="small" style={{ cursor: "pointer" }}>Edit section</summary>
            <form action={saveSection} className="form" style={{ marginTop: 8 }}><H k="position">{id}</H><H k="id">{sec.id}</H>
              <label className="f full">Title<input name="title" maxLength={160} required defaultValue={sec.title} /></label>
              <label className="f full">Text <span className="small mut" style={{ fontWeight: 400 }}>(a blank line starts a new paragraph)</span><textarea name="body" rows={6} maxLength={8000} defaultValue={sec.body ?? ""} /></label>
              <label className="f full">Tip to remember<input name="tip" maxLength={600} defaultValue={sec.tip ?? ""} /></label>
              <div className="row full"><button className="btn pri sm">Save section</button></div></form>
            <form action={removeSection} style={{ marginTop: 8 }}><H k="position">{id}</H><H k="id">{sec.id}</H><button className="btn sm">Delete section</button></form>
          </details>
        </section>))}
      <details className="box sec"><summary style={{ cursor: "pointer" }}><b>+ Add a section</b></summary>
        <form action={saveSection} className="form" style={{ marginTop: 10 }}><H k="position">{id}</H>
          <label className="f full">Title<input name="title" maxLength={160} required /></label>
          <label className="f full">Text<textarea name="body" rows={6} maxLength={8000} /></label>
          <label className="f full">Tip to remember<input name="tip" maxLength={600} /></label>
          <div className="row full"><button className="btn pri sm">Add section</button></div></form></details>
      <section className="box sec"><div className="bh"><h2>Add images, diagrams, PDFs or video</h2></div>
        <MediaUploader position={id} sections={d.sections.map((x) => ({ id: x.id, title: x.title }))} addMedia={addMedia} /></section>
    </>}

    {tab === "evaluation" && (
      <section className="box sec">
        <div className="bh"><h2>Hands-on evaluation requirements</h2></div>
        <p className="small mut" style={{ margin: "0 0 8px" }}>Techs see this list before they book. The production company ticks each item during the evaluation; a pass needs every required item ticked.</p>
        {d.requirements.length === 0 ? <div className="empty">No requirements yet. Companies can still record a pass or not.</div> : d.requirements.map((r, n) => (
          <div key={r.id} id={`r-${r.id}`} className="qm-q">
            <div className="qm-q-head"><span className="qm-n">{n + 1}</span>
              <form action={saveRequirement} className="row" style={{ flex: 1, gap: 8, minWidth: 0 }}><H k="position">{id}</H><H k="id">{r.id}</H>
                <input name="text" defaultValue={r.text} maxLength={400} required style={{ flex: "1 1 260px", minWidth: 0 }} aria-label="Requirement" />
                <label className="row small" style={{ gap: 6 }}><input type="checkbox" name="required" value="1" defaultChecked={r.required} style={{ width: "auto" }} />Required</label>
                <button className="btn sm">Save</button></form>
              <Move kind="requirement" itemId={r.id} />
              <form action={removeRequirement}><H k="position">{id}</H><H k="id">{r.id}</H><button className="btn sm" aria-label="Remove requirement">Remove</button></form>
            </div>
          </div>))}
        <form action={saveRequirement} className="row" style={{ gap: 8, marginTop: 12 }}><H k="position">{id}</H>
          <input name="text" maxLength={400} required placeholder="e.g. Ring out a podium mic and a lav" style={{ flex: "1 1 300px", minWidth: 0 }} aria-label="New requirement" />
          <label className="row small" style={{ gap: 6 }}><input type="checkbox" name="required" value="1" defaultChecked style={{ width: "auto" }} />Required</label>
          <button className="btn pri sm">Add requirement</button></form>
      </section>)}

    {tab === "versions" && (
      <section className="box sec">
        <div className="bh"><h2>Version history</h2></div>
        <p className="small mut" style={{ margin: "0 0 8px" }}>Each publish locks a copy. Techs who started on an older version finish on it, and every result records its version.</p>
        {d.versions.length === 0 ? <div className="empty">Not published yet.</div> : (
          <table className="qm-table"><thead><tr><th>Version</th><th>Published</th><th>By</th><th>Questions</th><th>Rules</th></tr></thead>
            <tbody>{d.versions.map((v) => (
              <tr key={v.version}><td><b>v{v.version}</b>{v.version === qz?.current_version && <span className="chip green" style={{ marginLeft: 6 }}>Live</span>}</td>
                <td className="small">{when(v.published_at)}</td><td className="small">{v.by ?? "Set up by Claude (starting content)"}</td><td className="small">{v.questions}</td>
                <td className="small">{v.settings ? `${v.settings.per_attempt} per try · ${v.settings.pass_pct}% · ${v.settings.retry_hours} h` : ""}</td></tr>))}</tbody></table>)}
      </section>)}
  </>);
}

function MediaRow({ m, id, Move }: { m: Media; id: string; Move: (p: { kind: string; itemId: string }) => React.ReactNode }) {
  return (
    <div className="qm-q" style={{ display: "flex", gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 260px", minWidth: 0 }}><StudyMedia m={m} /></div>
      <span className="row" style={{ gap: 6 }}><Move kind="media" itemId={m.id} />
        <form action={removeMedia}><input type="hidden" name="position" value={id} /><input type="hidden" name="id" value={m.id} /><button className="btn sm">Remove</button></form></span>
    </div>);
}
