import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { posLabel } from "@/lib/positions";
import { importCsv, move, resolveReview, saveDepartment, savePosition, setActive } from "./actions";

type Dept = { id: string; name: string; display_order: number; active: boolean };
type Pos = { id: string; department_id: string; acronym: string; title: string; overview: string; aliases: string[]; qualification_required: boolean;
  qualification_note: string | null; active: boolean; display_order: number; review_flag: boolean; review_resolved: boolean; review_note: string | null; updated_at: string };

export default async function DirectoryAdmin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data: isAdmin } = await s.supabase.rpc("admin_can", { p_perm: "content" });
  const shell = (c: React.ReactNode) => (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/directory" title="Position Directory">
      <div className="head"><div><h1>Position Directory</h1><p className="sub">The master list of AV departments and positions used across MyAVSpace.</p></div>
        {isAdmin && <div className="acts"><a className="btn" href="/admin/directory/export" data-testid="dir-export">Export CSV</a></div>}</div>
      <Flash msg={sp.msg} err={sp.err} />{c}
    </Shell>
  );
  if (!isAdmin) return shell(<div className="empty" data-testid="dir-denied">Only MyAVSpace admins can manage the position directory.</div>);

  const [{ data: dRows }, { data: pRows }] = await Promise.all([
    s.supabase.from("av_departments").select("id, name, display_order, active").order("display_order"),
    s.supabase.from("av_positions").select("id, department_id, acronym, title, overview, aliases, qualification_required, qualification_note, active, display_order, review_flag, review_resolved, review_note, updated_at").order("display_order"),
  ]);
  const depts = (dRows ?? []) as Dept[];
  const all = (pRows ?? []) as Pos[];
  const deptName = new Map(depts.map((d) => [d.id, d.name]));
  const tab = ["positions", "review", "departments", "import"].includes(sp.tab ?? "") ? sp.tab! : "positions";
  const q = (sp.q ?? "").trim().toLowerCase();
  const status = sp.status ?? "all";
  const flag = sp.flag ?? "";
  const shown = all.filter((p) => (!sp.dept || p.department_id === sp.dept)
    && (status === "all" || (status === "active" ? p.active : !p.active))
    && (!flag || (flag === "review" ? p.review_flag && !p.review_resolved : p.qualification_required))
    && (!q || [p.acronym, p.title, p.overview, ...p.aliases].some((t) => t.toLowerCase().includes(q))));
  const queue = all.filter((p) => p.review_flag && !p.review_resolved);
  const filtering = !!(q || sp.dept || status !== "all" || flag);
  // Hidden fields so every action returns to the same view.
  const Keep = ({ anchor }: { anchor?: string }) => <>{(["tab", "q", "dept", "status", "flag"] as const).map((k) => sp[k] ? <input key={k} type="hidden" name={`_${k}`} value={sp[k]} /> : null)}
    {anchor && <input type="hidden" name="_anchor" value={anchor} />}</>;
  const tabHref = (t: string) => `/admin/directory?tab=${t}`;
  const stat = (label: string, n: number, testid: string) => <div className="box stat" data-testid={testid}><span className="small mut">{label}</span><b style={{ fontSize: 24 }}>{n}</b></div>;

  const PosForm = ({ p }: { p?: Pos }) => (
    <form action={savePosition} className="form dir-form" data-testid={p ? "dir-edit-form" : "dir-add-form"}>
      <Keep anchor={p ? `p-${p.id}` : undefined} />{p && <input type="hidden" name="id" value={p.id} />}
      <label className="f">Department<select name="department" defaultValue={p?.department_id ?? sp.dept ?? depts[0]?.id} required data-testid="dir-f-dept">
        {depts.map((d) => <option key={d.id} value={d.id}>{d.name}{d.active ? "" : " (inactive)"}</option>)}</select></label>
      <label className="f short">Acronym<input name="acronym" defaultValue={p?.acronym} required maxLength={40} data-testid="dir-f-acronym" /></label>
      <label className="f">Title<input name="title" defaultValue={p?.title} required maxLength={140} data-testid="dir-f-title" /></label>
      <label className="f full">Responsibility overview<textarea name="overview" defaultValue={p?.overview} required rows={2} maxLength={1200} data-testid="dir-f-overview" /></label>
      <label className="f full">Other names (aliases, separated by commas)<input name="aliases" defaultValue={p?.aliases.join(", ")} data-testid="dir-f-aliases" /></label>
      <label className="f full">Required qualification (leave blank if none)<input name="qual_note" defaultValue={p?.qualification_note ?? ""} placeholder="e.g. Requires a verified ETCP Certified Rigger (Arena)." data-testid="dir-f-qual" /></label>
      <label className="small row" style={{ gap: 6 }}><input type="checkbox" name="active" defaultChecked={p ? p.active : true} data-testid="dir-f-active" /> Active (shown in pickers)</label>
      <div className="full"><button className="btn pri" data-testid="dir-f-save">{p ? "Save position" : "Add position"}</button></div>
    </form>
  );

  return shell(<>
    <div className="grid dir-stats">
      {stat("Departments", depts.length, "dir-total-depts")}{stat("Positions", all.length, "dir-total-pos")}{stat("Active", all.filter((p) => p.active).length, "dir-total-active")}
      {stat("Inactive", all.filter((p) => !p.active).length, "dir-total-inactive")}{stat("Need verified cert", all.filter((p) => p.qualification_required).length, "dir-total-qual")}
      {stat("To review", queue.length, "dir-total-review")}
    </div>
    <nav className="tabs sec" aria-label="Directory sections">
      {[["positions", "Positions"], ["review", `Review queue (${queue.length})`], ["departments", "Departments"], ["import", "Import"]].map(([t, l]) =>
        <Link key={t} href={tabHref(t)} className={tab === t ? "on" : ""} aria-current={tab === t ? "page" : undefined} data-testid={`dir-tab-${t}`}>{l}</Link>)}
    </nav>

    {tab === "positions" && <>
      <form className="box sec roster-filters" action="/admin/directory" data-testid="dir-filters">
        <label className="f">Search<input name="q" defaultValue={sp.q ?? ""} placeholder="Title, acronym, alias or responsibility" data-testid="dir-q" /></label>
        <label className="f">Department<select name="dept" defaultValue={sp.dept ?? ""} data-testid="dir-dept"><option value="">All</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label className="f">Status<select name="status" defaultValue={status} data-testid="dir-status"><option value="all">All</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
        <label className="f">Show<select name="flag" defaultValue={flag} data-testid="dir-flag"><option value="">Everything</option><option value="review">Flagged for review</option><option value="qual">Needs verified certification</option></select></label>
        <div className="row" style={{ gap: 8, alignSelf: "end" }}><button className="btn pri" data-testid="dir-apply">Filter</button>{filtering && <Link className="btn" href="/admin/directory">Clear</Link>}</div>
        <div className="small mut full" data-testid="dir-count">{shown.length} of {all.length} positions</div>
      </form>
      <details className="box sec" data-testid="dir-add"><summary style={{ cursor: "pointer" }}><b>Add a position</b></summary><PosForm /></details>
      {depts.filter((d) => shown.some((p) => p.department_id === d.id)).map((d) => {
        const list = shown.filter((p) => p.department_id === d.id);
        return (
          <details key={d.id} className="box sec dir-dept" open={filtering} data-testid="dir-section" data-dept={d.name}>
            <summary><b>{d.name}</b> <span className="small mut">{list.length} position{list.length === 1 ? "" : "s"}{d.active ? "" : " · department inactive"}</span></summary>
            <div className="list">{list.map((p) => (
              <div key={p.id} id={`p-${p.id}`} className="dir-row" data-testid="dir-row" data-acronym={p.acronym} data-title={p.title}>
                <div className="hrow">
                  <span style={{ minWidth: 0 }}><b>{posLabel(p)}</b>
                    {!p.active && <span className="chip" style={{ marginLeft: 6 }} data-testid="dir-inactive">Inactive</span>}
                    {p.qualification_required && <span className="chip amber" style={{ marginLeft: 6 }}>Verified cert</span>}
                    {p.review_flag && !p.review_resolved && <span className="chip red" style={{ marginLeft: 6 }}>Review</span>}
                    <div className="small mut">{p.overview}</div>
                    {p.aliases.length > 0 && <div className="small mut" data-testid="dir-aliases">Also: {p.aliases.join(", ")}</div>}</span>
                  <span className="row dir-acts">
                    {(["-1", "1"] as const).map((dir) => <form key={dir} action={move}><Keep anchor={`p-${p.id}`} /><input type="hidden" name="kind" value="position" /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="dir" value={dir} />
                      <button className="btn sm ghost" aria-label={`Move ${p.title} ${dir === "-1" ? "up" : "down"}`} data-testid={dir === "-1" ? "dir-up" : "dir-down"}>{dir === "-1" ? "↑" : "↓"}</button></form>)}
                    <form action={setActive}><Keep anchor={`p-${p.id}`} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={p.active ? "0" : "1"} />
                      <button className="btn sm" data-testid="dir-toggle">{p.active ? "Deactivate" : "Activate"}</button></form>
                  </span>
                </div>
                <details className="small"><summary data-testid="dir-edit">Edit</summary><PosForm p={p} /></details>
              </div>
            ))}</div>
          </details>
        );
      })}
      {shown.length === 0 && <div className="empty">No positions match.</div>}
      <p className="small mut">Positions are never deleted. Deactivating one hides it from new selections; people who already list it and past bookings keep it.</p>
    </>}

    {tab === "review" && <section className="box sec" data-testid="dir-review">
      <div className="bh"><h2>Possible duplicates and overlaps</h2></div>
      <p className="small mut" style={{ marginTop: 0 }}>Positions that share a title or acronym with another one. Nothing is merged or removed automatically: keep both, deactivate one, or add the other name as an alias, then mark it reviewed.</p>
      {queue.length === 0 && <div className="empty">Nothing waiting for review.</div>}
      <div className="list">{queue.map((p) => (
        <div key={p.id} className="hrow" data-testid="dir-review-row" data-acronym={p.acronym}>
          <span><b>{posLabel(p)}</b> <span className="small mut">· {deptName.get(p.department_id)}</span><div className="small">{p.review_note}</div></span>
          <form action={resolveReview} className="row"><Keep /><input type="hidden" name="id" value={p.id} />
            <input name="note" placeholder="What you decided (optional)" maxLength={300} style={{ width: 220 }} data-testid="dir-review-note" />
            <button className="btn sm pri" data-testid="dir-resolve">Mark reviewed</button></form>
        </div>
      ))}</div>
    </section>}

    {tab === "departments" && <section className="box sec" data-testid="dir-depts">
      <div className="bh"><h2>Departments</h2></div>
      <div className="list">{depts.map((d) => (
        <div key={d.id} className="hrow" data-testid="dir-dept-row" data-name={d.name}>
          <form action={saveDepartment} className="row" style={{ flex: 1, gap: 8 }}><Keep /><input type="hidden" name="id" value={d.id} />
            <input name="name" defaultValue={d.name} required maxLength={80} aria-label="Department name" data-testid="dir-dept-name" style={{ flex: 1 }} />
            <label className="small row" style={{ gap: 4 }}><input type="checkbox" name="active" defaultChecked={d.active} /> Active</label>
            <span className="small mut">{all.filter((p) => p.department_id === d.id).length}</span>
            <button className="btn sm" data-testid="dir-dept-save">Save</button></form>
          <span className="row">{(["-1", "1"] as const).map((dir) => <form key={dir} action={move}><Keep /><input type="hidden" name="kind" value="department" /><input type="hidden" name="id" value={d.id} /><input type="hidden" name="dir" value={dir} />
            <button className="btn sm ghost" aria-label={`Move ${d.name} ${dir === "-1" ? "up" : "down"}`} data-testid={dir === "-1" ? "dir-dept-up" : "dir-dept-down"}>{dir === "-1" ? "↑" : "↓"}</button></form>)}</span>
        </div>
      ))}</div>
      <form action={saveDepartment} className="row" style={{ marginTop: 12, gap: 8 }} data-testid="dir-dept-add"><Keep />
        <input name="name" required maxLength={80} placeholder="New department name" data-testid="dir-dept-new" style={{ flex: 1 }} /><button className="btn pri">Add department</button></form>
    </section>}

    {tab === "import" && <section className="box sec" data-testid="dir-import">
      <div className="bh"><h2>Import positions</h2></div>
      <p className="small" style={{ marginTop: 0 }}>Upload or paste a CSV with a header row: <code>department, acronym, title, responsibility, aliases, qualification_note</code>. Separate aliases with semicolons. An exported CSV can be edited and imported again.</p>
      <p className="small mut">Importing is safe to repeat: a row with the same department, acronym and title updates that position instead of adding a copy. Aliases are added, never removed. Nothing is deleted.</p>
      <form action={importCsv} className="form"><Keep />
        <label className="f full">CSV file<input type="file" name="file" accept=".csv,text/csv" data-testid="dir-import-file" /></label>
        <label className="f full">Or paste CSV<textarea name="csv" rows={6} placeholder={"department,acronym,title,responsibility,aliases,qualification_note\nAudio,A2,Audio Technician,Supports the A1...,Audio Assist;Second Audio,"} data-testid="dir-import-text" /></label>
        <div className="full"><button className="btn pri" data-testid="dir-import-go">Import</button></div>
      </form>
    </section>}
  </>);
}
