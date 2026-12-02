"use client";
import { useMemo, useState } from "react";
import { addPosition } from "./actions";

type Dept = { id: string; name: string };
type Pos = { id: string; department_id: string; acronym: string; title: string; overview: string; aliases: string[]; qualification_note: string | null };
type Opt = { id: string; name: string };

export const ASSIGNMENTS: [string, string][] = [
  ["load_in", "Load-in"], ["setup", "Setup"], ["rehearsal", "Rehearsal"], ["show", "Show"],
  ["standby", "Standby"], ["strike", "Load-out / Strike"], ["prep", "Equipment preparation"],
];
const LEVELS: [string, string][] = [["entry", "Entry Level"], ["intermediate", "Intermediate"], ["advanced", "Advanced"], ["expert", "Expert"]];
const label = (p: { acronym: string; title: string }) => (p.acronym.toLowerCase() === p.title.toLowerCase() ? p.title : `${p.acronym} — ${p.title}`);

export default function PositionRequestForm({ event, start, end, depts, positions, skills, certs }:
  { event: string; start: string; end: string; depts: Dept[]; positions: Pos[]; skills: Opt[]; certs: Opt[] }) {
  const [dept, setDept] = useState("");
  const [q, setQ] = useState("");
  const [pid, setPid] = useState("");
  const query = q.trim().toLowerCase();
  const list = useMemo(() => positions.filter((p) => (!dept || p.department_id === dept)
    && (!query || [p.acronym, p.title, ...p.aliases].some((t) => t.toLowerCase().includes(query)))), [positions, dept, query]);
  const sel = positions.find((p) => p.id === pid);
  return (
    <form action={addPosition} className="posreq" data-testid="position-request-form">
      <input type="hidden" name="event" value={event} />
      <h3>Add a position</h3>
      <div className="posreq-grid">
        <label className="f">Department<select value={dept} onChange={(e) => setDept(e.target.value)} data-testid="pr-dept">
          <option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label className="f">Find a position<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, acronym or other name" data-testid="pr-search" /></label>
        <label className="f full">Position<select name="position_id" required value={pid} onChange={(e) => setPid(e.target.value)} data-testid="pr-position">
          <option value="">{list.length ? `Choose a position (${list.length})` : "No positions match"}</option>
          {depts.filter((d) => list.some((p) => p.department_id === d.id)).map((d) => (
            <optgroup key={d.id} label={d.name}>{list.filter((p) => p.department_id === d.id).map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}</optgroup>
          ))}</select></label>
      </div>
      {sel && <div className="posreq-resp" data-testid="pr-responsibility"><b>Responsibilities</b><p>{sel.overview}</p>
        {sel.qualification_note && <p className="pp-q small" data-testid="pr-qual">{sel.qualification_note} A verified certification is required before booking.</p>}</div>}
      <div className="posreq-grid">
        <label className="f">Date<input name="date" type="date" required min={start} max={end} defaultValue={start} data-testid="pr-date" /></label>
        <label className="f short">Call<input name="call" type="time" required defaultValue="07:00" data-testid="pr-call" /></label>
        <label className="f short">Hours<input name="hours" type="number" min="1" max="24" step="0.5" defaultValue="10" /></label>
        <label className="f short">Need<input name="headcount" type="number" min="1" max="50" defaultValue="1" data-testid="pr-need" /></label>
        <label className="f">Assignment<select name="assignment_type" defaultValue="show" data-testid="pr-assignment">{ASSIGNMENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="f">Minimum level<select name="min_level" defaultValue="" data-testid="pr-level"><option value="">Any</option>{LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="f">Room or area<input name="room" maxLength={120} placeholder="e.g. Ballroom B" data-testid="pr-room" /></label>
      </div>
      <div className="posreq-grid">
        <details className="f"><summary data-testid="pr-skills-toggle">Required specializations</summary>
          <div className="posreq-checks">{skills.map((s) => <label key={s.id} className="small"><input type="checkbox" name="req_skill" value={s.id} data-testid="pr-skill" data-name={s.name} /> {s.name}</label>)}</div></details>
        <details className="f"><summary data-testid="pr-certs-toggle">Required certifications</summary>
          <div className="posreq-checks">{certs.map((c) => <label key={c.id} className="small"><input type="checkbox" name="req_cert" value={c.id} data-testid="pr-cert" data-name={c.name} /> {c.name}</label>)}</div></details>
      </div>
      <label className="f full">Notes for this assignment<textarea name="extra" rows={2} maxLength={1000} placeholder="Added to the standard responsibilities for this booking only" data-testid="pr-extra" /></label>
      <button className="btn pri" data-testid="pr-add">Add position</button>
    </form>
  );
}
