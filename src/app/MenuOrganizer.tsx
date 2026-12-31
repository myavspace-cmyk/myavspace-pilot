"use client";
// Reorder, hide and reset the pages of this workstation's menu (switch: menu_organizer). The first 5 visible pages are
// the bottom bar. Saved to the user's own account (src/app/menu-actions.ts). Display only: pages keep their own checks.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { resetMenu, saveMenu } from "./menu-actions";

export type OrgItem = { href: string; label: string; icon: string };
const Ico = ({ html }: { html: string }) => <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;
const key = (href: string) => href.split("?")[0];

export default function MenuOrganizer({ ws, items, hidden, onDone }: { ws: string; items: OrgItem[]; hidden: OrgItem[]; onDone?: () => void }) {
  const router = useRouter();
  const [rows, setRows] = useState(() => [...items.map((i) => ({ i, off: false })), ...hidden.map((i) => ({ i, off: true }))]);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, start] = useTransition();
  const edit = (next: typeof rows) => { setRows(next); setDirty(true); setMsg(""); };
  const move = (n: number, dir: -1 | 1) => {
    const t = n + dir;
    if (t < 0 || t >= rows.length) return;
    const next = rows.slice();
    [next[n], next[t]] = [next[t], next[n]];
    edit(next);
  };
  const toggle = (n: number) => edit(rows.map((r, k) => (k === n ? { ...r, off: !r.off } : r)));
  let shown = 0;
  const place = rows.map((r) => (r.off ? 0 : ++shown));
  const done = () => start(async () => {
    if (!dirty) { onDone?.(); return; }
    const res = await saveMenu(ws, rows.map((r) => key(r.i.href)), rows.filter((r) => r.off).map((r) => key(r.i.href)));
    if (!res.ok) { setMsg(res.error); return; }
    setDirty(false); setMsg("Saved."); router.refresh(); onDone?.();
  });
  const reset = () => {
    if (!window.confirm("Go back to the standard menu for this workstation?")) return;
    start(async () => {
      const res = await resetMenu(ws);
      if (!res.ok) { setMsg(res.error); return; }
      setDirty(false); setMsg("Back to the standard menu."); router.refresh(); onDone?.();
    });
  };
  return (
    <div className="mo" data-testid="menu-organizer">
      <p className="mo-hint">Use the arrows to reorder. Your first {Math.min(5, shown)} shown pages are your bottom bar.</p>
      <ol className="mo-list">
        {rows.map((r, n) => (
          <li key={r.i.href} className={r.off ? "mo-row off" : "mo-row"} data-testid="mo-row">
            <span className="mo-n" aria-hidden="true">{place[n] >= 1 && place[n] <= 5 ? place[n] : ""}</span>
            <Ico html={r.i.icon} /><span className="mo-l">{r.i.label}{r.off && <small> · hidden</small>}</span>
            <button type="button" className="mo-b" aria-label={`Move ${r.i.label} up`} disabled={busy} onClick={() => move(n, -1)} data-testid="mo-up">↑</button>
            <button type="button" className="mo-b" aria-label={`Move ${r.i.label} down`} disabled={busy} onClick={() => move(n, 1)} data-testid="mo-down">↓</button>
            <button type="button" className="mo-b mo-h" aria-pressed={r.off} aria-label={r.off ? `Show ${r.i.label}` : `Hide ${r.i.label}`} disabled={busy}
              onClick={() => toggle(n)} data-testid="mo-hide">{r.off ? "Show" : "Hide"}</button>
          </li>
        ))}
      </ol>
      <div className="mo-act">
        <button type="button" className="btn sm" onClick={reset} disabled={busy} data-testid="mo-reset">Reset to standard</button>
        <button type="button" className="btn sm pri" onClick={done} disabled={busy} data-testid="mo-done">{busy ? "Saving…" : dirty ? "Save" : "Done"}</button>
      </div>
      <p className="mo-msg" aria-live="polite" aria-atomic="true" data-testid="mo-msg">{msg}</p>
    </div>
  );
}
