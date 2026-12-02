"use client";
import { useMemo, useState } from "react";
import { savePositions } from "./positions-actions";

export type Dept = { id: string; name: string };
export type Pos = { id: string; department_id: string; title: string; acronym: string; overview: string; aliases: string[]; active: boolean; qualification_note: string | null };
export type Mine = { position_id: string; level: string | null; years: number | null };

export const LEVELS: [string, string, string][] = [
  ["entry", "Entry Level", "Basic knowledge; requires supervision."],
  ["intermediate", "Intermediate", "Can perform standard responsibilities with limited assistance."],
  ["advanced", "Advanced", "Can independently perform complex assignments and troubleshoot systems."],
  ["expert", "Expert", "Extensive experience with advanced systems and departmental leadership."],
];
export const posLabel = (p: { acronym: string; title: string }) => (p.acronym.toLowerCase() === p.title.toLowerCase() ? p.title : `${p.acronym} — ${p.title}`);

export default function PositionPicker({ depts, positions, mine, preferred }: { depts: Dept[]; positions: Pos[]; mine: Mine[]; preferred: string | null }) {
  const byId = useMemo(() => new Map(positions.map((p) => [p.id, p])), [positions]);
  const [sel, setSel] = useState<Map<string, Mine>>(() => new Map(mine.map((m) => [m.position_id, m])));
  const [pref, setPref] = useState<string>(preferred ?? "");
  const [prefLost, setPrefLost] = useState(false);
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("all");
  const [onlySel, setOnlySel] = useState(false);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const query = q.trim().toLowerCase();
  const match = (p: Pos) => !query || [p.title, p.acronym, ...p.aliases].some((t) => t.toLowerCase().includes(query));
  const visible = (p: Pos) => (p.active || sel.has(p.id)) && match(p) && (!onlySel || sel.has(p.id)) && (dept === "all" || p.department_id === dept);
  const toggle = (id: string) => {
    const next = new Map(sel);
    if (next.has(id)) {
      next.delete(id);
      if (pref === id) { setPref(""); setPrefLost(true); }
    } else {
      next.set(id, { position_id: id, level: null, years: null });
      if (!pref && next.size === 1) setPref(id);
    }
    setSel(next);
  };
  const setField = (id: string, k: "level" | "years", v: string) => {
    const next = new Map(sel); const m = { ...next.get(id)! };
    if (k === "level") m.level = v || null; else m.years = v === "" ? null : Number(v);
    next.set(id, m); setSel(next);
  };
  const isOpen = (d: string) => open.has(d) || !!query || onlySel || dept === d;
  const selected = [...sel.keys()].map((id) => byId.get(id)).filter(Boolean) as Pos[];
  const needPref = sel.size > 0 && !sel.has(pref);
  return (
    <form action={savePositions} className="box sec pp" data-testid="positions-picker">
      <div className="bh"><h2>Professional Positions &amp; Skills</h2><span className="chip blue" data-testid="pp-count">{sel.size} position{sel.size === 1 ? "" : "s"} selected</span></div>
      <p className="small mut" style={{ margin: "0 0 10px" }}>Select every position you&apos;re qualified to perform, then choose one preferred position. It shows under your name across MyAVSpace.</p>
      <div className="pp-tools">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title, acronym or other name" aria-label="Search positions" data-testid="pp-search" />
        <label className="pp-only small"><input type="checkbox" checked={onlySel} onChange={(e) => setOnlySel(e.target.checked)} data-testid="pp-only" /> Selected only</label>
        <button type="button" className="btn sm" onClick={() => setOpen(new Set(depts.map((d) => d.id)))} data-testid="pp-expand">Expand all</button>
        <button type="button" className="btn sm" onClick={() => setOpen(new Set())} data-testid="pp-collapse">Collapse all</button>
      </div>
      <div className="pp-chips" role="group" aria-label="Department filter">
        {[{ id: "all", name: "All departments" }, ...depts].map((d) => (
          <button type="button" key={d.id} className={`pp-chip${dept === d.id ? " on" : ""}`} aria-pressed={dept === d.id} onClick={() => setDept(d.id)} data-testid="pp-dept">{d.name}</button>
        ))}
      </div>
      <div className="pp-depts">
        {depts.map((d) => {
          const list = positions.filter((p) => p.department_id === d.id && visible(p));
          if (!list.length) return null;
          const n = positions.filter((p) => p.department_id === d.id && sel.has(p.id)).length;
          const o = isOpen(d.id);
          return (
            <section key={d.id} className="pp-dept" data-testid="pp-section" data-dept={d.name}>
              <button type="button" className="pp-dh" aria-expanded={o} onClick={() => { const s = new Set(open); if (s.has(d.id)) s.delete(d.id); else s.add(d.id); setOpen(s); }} data-testid="pp-dept-toggle">
                <span aria-hidden="true">{o ? "▾" : "▸"}</span><b>{d.name}</b><span className="small mut">{n} selected</span>
              </button>
              {o && <div className="pp-list">{list.map((p) => {
                const m = sel.get(p.id);
                return (
                  <div key={p.id} className={`pp-row${m ? " on" : ""}`} data-testid="pp-row" data-acronym={p.acronym} data-title={p.title}>
                    <label className="pp-pick"><input type="checkbox" checked={!!m} onChange={() => toggle(p.id)} data-testid="pp-check" />
                      <span><b>{posLabel(p)}</b>{!p.active && <span className="chip" style={{ marginLeft: 6 }}>Inactive</span>}
                        <span className="pp-ov small mut" data-testid="pp-overview">{p.overview}</span>
                        {p.qualification_note && <span className="pp-q small">{p.qualification_note}</span>}</span></label>
                    {m && <div className="pp-exp">
                      <label className="small">Experience level<select value={m.level ?? ""} onChange={(e) => setField(p.id, "level", e.target.value)} data-testid="pp-level">
                        <option value="">Not set</option>{LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                      <label className="small">Years<input type="number" min={0} max={60} step={0.5} value={m.years ?? ""} onChange={(e) => setField(p.id, "years", e.target.value)} data-testid="pp-years" style={{ width: 80 }} /></label>
                    </div>}
                  </div>
                );
              })}</div>}
            </section>
          );
        })}
        {!depts.some((d) => positions.some((p) => p.department_id === d.id && visible(p))) && <div className="empty">No positions match.</div>}
      </div>
      <div className="pp-sel" data-testid="pp-selected">
        <h3>Your selected positions</h3>
        {selected.length === 0 ? <div className="small mut">None yet.</div> : <ul>{selected.map((p) => {
          const m = sel.get(p.id)!; const lv = LEVELS.find(([k]) => k === m.level)?.[1];
          return <li key={p.id} data-testid="pp-sel-item"><span><b>{posLabel(p)}</b><span className="small mut">{[lv ?? "Level not set", m.years != null ? `${m.years} yr${m.years === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")}</span></span>
            <button type="button" className="btn sm ghost" onClick={() => toggle(p.id)} aria-label={`Remove ${p.title}`}>Remove</button></li>;
        })}</ul>}
        <label className="f">Preferred position
          <select value={sel.has(pref) ? pref : ""} onChange={(e) => { setPref(e.target.value); setPrefLost(false); }} disabled={!sel.size} data-testid="pp-preferred" aria-invalid={needPref}>
            <option value="">{sel.size ? "Choose one of your selected positions" : "Select a position first"}</option>
            {selected.map((p) => <option key={p.id} value={p.id}>{posLabel(p)}</option>)}</select></label>
        {needPref && <div className="small" style={{ color: "var(--red)" }} role="alert" data-testid="pp-pref-msg">{prefLost ? "You removed your preferred position. Choose another one before saving." : "Choose your preferred position before saving."}</div>}
        <p className="small mut" style={{ margin: "8px 0 0" }}>Experience levels and years are self-reported and are not independently verified.</p>
        <details className="small mut" style={{ marginTop: 6 }}><summary>What the experience levels mean</summary><ul style={{ margin: "6px 0 0 18px", padding: 0 }}>{LEVELS.map(([k, l, d]) => <li key={k}><b>{l}:</b> {d}</li>)}</ul></details>
      </div>
      <input type="hidden" name="payload" value={JSON.stringify([...sel.values()])} />
      <input type="hidden" name="preferred" value={sel.has(pref) ? pref : ""} />
      <div style={{ marginTop: 12 }}><button className="btn pri" disabled={needPref} data-testid="pp-save">Save changes</button></div>
    </form>
  );
}
