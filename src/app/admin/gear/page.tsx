import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import LucideIcon from "@/app/LucideIcon";
import { saveGear, saveGearQuestion, setGearActive } from "./actions";

type Qn = { id: string; prompt: string; options: string[]; answer: number; active: boolean };
type G = { gear_id: string; brand: string; model: string; category: string; description: string | null; tips: string | null; manual_url: string | null;
  photo_path: string | null; active: boolean; position_ids: string[]; questions: Qn[] };
type P = { position_id: string; acronym: string; title: string };

// MyAVSpace admin: manage the gear list and gear-quiz questions for each position.
export default async function AdminGear({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data: isAdmin } = await s.supabase.rpc("admin_can", { p_perm: "content" });
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/gear" title="Gear lists">
      <div className="head"><div><h1>Gear lists</h1><p className="sub">The gear techs study for each position, and the gear-quiz questions about it. A position&apos;s gear quiz opens once it has at least 5 questions; techs get up to 10 at random.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {c}
    </Shell>);
  if (!isAdmin) return shell(<div className="empty">Only MyAVSpace admins can manage gear.</div>);
  const [{ data: bank, error }, { data: qp }] = await Promise.all([s.supabase.rpc("admin_gear_bank"), s.supabase.rpc("quiz_overview")]);
  if (error) return shell(<div className="empty">{error.message}</div>);
  const gear = (bank ?? []) as G[];
  const positions = (qp ?? []) as P[];
  const filter = sp.pos && positions.some((p) => p.position_id === sp.pos) ? sp.pos : "";
  const shown = filter ? gear.filter((g) => g.position_ids.includes(filter)) : gear;
  const acr = (ids: string[]) => positions.filter((p) => ids.includes(p.position_id)).map((p) => p.acronym).join(", ") || "No position";
  const photo = (p: string) => s.supabase.storage.from("gear-photos").getPublicUrl(p).data.publicUrl;
  const count = (pid: string) => gear.filter((g) => g.active && g.position_ids.includes(pid)).reduce((n, g) => n + g.questions.filter((q) => q.active).length, 0);

  const GearFields = ({ g }: { g?: G }) => (<>
    <label className="f">Brand<input name="brand" required maxLength={80} defaultValue={g?.brand} placeholder="Yamaha" /></label>
    <label className="f">Model<input name="model" required maxLength={120} defaultValue={g?.model} placeholder="CL5" /></label>
    <label className="f">Category<input name="category" required maxLength={60} defaultValue={g?.category} placeholder="Mixing console" list="gear-cats" /></label>
    <label className="f">Manual or training link<input name="manual_url" type="url" maxLength={500} defaultValue={g?.manual_url ?? ""} placeholder="https://" /></label>
    <label className="f full">Description<textarea name="description" rows={2} maxLength={1500} defaultValue={g?.description ?? ""} /></label>
    <label className="f full">Tips<textarea name="tips" rows={2} maxLength={1500} defaultValue={g?.tips ?? ""} placeholder="What to know on a show" /></label>
    <label className="f">Photo{g?.photo_path ? " (replace)" : ""}<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></label>
    <fieldset className="f full" style={{ border: 0, padding: 0, margin: 0 }}><legend className="small" style={{ fontWeight: 600 }}>Positions</legend>
      <div className="row" style={{ gap: 12 }}>{positions.map((p) => (
        <label key={p.position_id} className="row small" style={{ gap: 4, fontWeight: 500 }}><input type="checkbox" name="positions" value={p.position_id} style={{ width: "auto" }}
          defaultChecked={g ? g.position_ids.includes(p.position_id) : p.position_id === filter} />{p.acronym}</label>))}</div></fieldset>
  </>);

  const QuestionForm = ({ gearId, q }: { gearId: string; q?: Qn }) => (
    <form action={saveGearQuestion} className="form gq-form">
      <input type="hidden" name="gear" value={gearId} />{q && <input type="hidden" name="id" value={q.id} />}
      <label className="f full">Question<input name="prompt" required maxLength={500} defaultValue={q?.prompt} placeholder="What does this do?" /></label>
      {[0, 1, 2, 3].map((i) => (
        <label key={i} className="f gq-opt"><span className="row" style={{ gap: 6 }}><input type="radio" name="answer" value={i} required defaultChecked={q ? q.answer === i : i === 0} style={{ width: "auto" }} />
          Answer {String.fromCharCode(65 + i)}{i < 2 ? "" : " (optional)"}</span>
          <input name={`opt${i}`} maxLength={300} defaultValue={q?.options[i] ?? ""} required={i < 2} /></label>))}
      <p className="small mut full" style={{ margin: 0 }}>Pick the circle next to the right answer. Techs see the answers in a shuffled order.</p>
      <div className="row full" style={{ gap: 6 }}><button className="btn sm pri">{q ? "Save question" : "Add question"}</button>
        {q && <button className="btn sm" name="active" value={q.active ? "0" : "1"}>{q.active ? "Turn off" : "Turn on"}</button>}</div>
    </form>);

  return shell(<>
    <datalist id="gear-cats">{[...new Set(gear.map((g) => g.category))].map((c) => <option key={c} value={c} />)}</datalist>
    <section className="box sec">
      <div className="row" style={{ gap: 8 }}>
        <a className={`btn sm${filter ? "" : " pri"}`} href="/admin/gear">All</a>
        {positions.map((p) => <a key={p.position_id} className={`btn sm${filter === p.position_id ? " pri" : ""}`} href={`/admin/gear?pos=${p.position_id}`}>{p.acronym} · {count(p.position_id)} q</a>)}
      </div>
    </section>

    <details className="box sec" data-testid="gear-add"><summary style={{ cursor: "pointer" }}><b>Add gear</b></summary>
      <form action={saveGear} className="form" style={{ marginTop: 10 }}><GearFields /><button className="btn pri" style={{ alignSelf: "end" }}>Add gear</button></form>
    </details>

    {shown.length === 0 ? <div className="empty">No gear yet.</div> : shown.map((g) => (
      <section key={g.gear_id} id={`g-${g.gear_id}`} className="box sec" data-testid="gear-admin-item" style={{ opacity: g.active ? 1 : 0.65 }}>
        <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
          {g.photo_path ? <img className="gr-thumb" src={photo(g.photo_path)} alt="" /> : <span className="qz-ico"><LucideIcon name="package" size={22} /></span>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="qz-name">{g.brand} {g.model} {!g.active && <span className="chip">Hidden</span>}</div>
            <div className="qz-sub">{g.category} · {acr(g.position_ids)} · {g.questions.filter((q) => q.active).length} question{g.questions.filter((q) => q.active).length === 1 ? "" : "s"}</div>
          </div>
          <form action={setGearActive}><input type="hidden" name="id" value={g.gear_id} /><input type="hidden" name="on" value={g.active ? "0" : "1"} />
            <button className="btn sm">{g.active ? "Hide" : "Show"}</button></form>
        </div>
        <details style={{ marginTop: 10 }}><summary className="small" style={{ cursor: "pointer" }}>Edit gear details</summary>
          <form action={saveGear} className="form" style={{ marginTop: 8 }}><input type="hidden" name="id" value={g.gear_id} /><input type="hidden" name="active" value={g.active ? "1" : "0"} /><GearFields g={g} />
            <button className="btn sm pri" style={{ alignSelf: "end" }}>Save gear</button></form></details>
        <div style={{ marginTop: 10 }}>
          {g.questions.map((q, i) => (
            <details key={q.id} className="gq"><summary><span className="small"><b>Q{i + 1}.</b> {q.prompt} {!q.active && <span className="chip">Off</span>}
              <span className="mut"> · ✓ {q.options[q.answer]}</span></span></summary><QuestionForm gearId={g.gear_id} q={q} /></details>))}
          <details className="gq"><summary className="small" style={{ fontWeight: 600 }}>+ Add a question</summary><QuestionForm gearId={g.gear_id} /></details>
        </div>
      </section>))}
  </>);
}
