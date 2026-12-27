"use client";
import { useState, type ReactNode, type FormEvent } from "react";
import { DEFAULT_UI, DEFAULT_BOTTOM, MENU_CATALOG, MENU_ICON_NAMES, safeMenuHref, type MenuEntry, type UiCustomization } from "@/lib/ui-customization";

type MenuKind = "side" | "bottom";
function defaults(kind: MenuKind): MenuEntry[] {
  return (kind === "side" ? MENU_CATALOG : DEFAULT_BOTTOM.flatMap(h => MENU_CATALOG.filter(x => x.href === h))).map(x => ({ ...x }));
}
function MenuEditor({ kind, value, onChange, children }: {
  kind: MenuKind; value: MenuEntry[] | null; onChange: (v: MenuEntry[] | null) => void; children: ReactNode;
}) {
  const [selected, setSelected] = useState("");
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const rows = value ?? defaults(kind);
  const update = (next: MenuEntry[]) => onChange(next);
  const change = (i: number, patch: Partial<MenuEntry>) => update(rows.map((r, n) => n === i ? { ...r, ...patch } : r));
  const move = (i: number, d: number) => {
    const next = rows.slice(); [next[i], next[i + d]] = [next[i + d], next[i]]; update(next);
  };
  const add = (entry: MenuEntry) => {
    if (rows.length >= 40 || rows.some(x => x.href === entry.href)) { setError("This menu already contains that link or has reached 40 items."); return; }
    update([...rows, entry]); setError("");
  };
  return <details className="box sec customization-section">
    <summary><h2>{kind === "side" ? "Side menu" : "Bottom menu"}</h2></summary>
    <p className="small mut">Change labels, icons and order. Existing pages remain subject to each account’s access permissions.</p>
    <div className="form sec">{children}</div>
    {rows.map((r, i) => <div className="form sec" key={r.href} style={{ borderBottom: "1px solid var(--line)", paddingBottom: 10 }}>
      <label className="f">Label<input required maxLength={40} value={r.label} onChange={e => change(i, { label: e.target.value })} /></label>
      <label className="f">Icon<select value={r.icon} onChange={e => change(i, { icon: e.target.value })}>{MENU_ICON_NAMES.map(x => <option key={x}>{x}</option>)}</select></label>
      <span className="small mut full">{r.href}</span>
      <div className="row full"><button type="button" className="btn sm" disabled={!i} onClick={() => move(i, -1)}>Up</button>
        <button type="button" className="btn sm" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>Down</button>
        <button type="button" className="btn sm ghost" onClick={() => update(rows.filter((_, n) => n !== i))}>Remove</button></div>
    </div>)}
    <div className="form sec">
      <label className="f">Add an existing page<select value={selected} onChange={e => setSelected(e.target.value)}>
        <option value="">Choose a page</option>{MENU_CATALOG.filter(x => !rows.some(r => r.href === x.href)).map(x => <option key={x.href} value={x.href}>{x.label}</option>)}
      </select></label>
      <button type="button" className="btn sm" disabled={!selected} onClick={() => {
        const entry = MENU_CATALOG.find(x => x.href === selected);
        if (entry) add({ ...entry }); setSelected("");
      }}>Add page</button>
      <label className="f">External HTTPS link<input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://" /></label>
      <label className="f">Link label<input maxLength={40} value={label} onChange={e => setLabel(e.target.value)} /></label>
      <button type="button" className="btn sm" onClick={() => {
        if (!url.startsWith("https://") || !safeMenuHref(url) || !label.trim()) { setError("Enter a valid HTTPS URL and label."); return; }
        add({ href: url, label: label.trim(), icon: "find" }); setUrl(""); setLabel("");
      }}>Add link</button>
      <p role="status" className="small">{error}</p>
      <button type="button" className="btn sm ghost" onClick={() => { onChange(null); setError(""); }}>Restore default menu</button>
    </div>
  </details>;
}

// Native details supports keyboard and touch. Reveal invalid fields before
// the browser moves focus to them when saving a collapsed section.
function revealInvalidSection(event: FormEvent<HTMLFormElement>) {
  if (!(event.target instanceof HTMLElement)) return;
  let parent = event.target.closest("details");
  while (parent) {
    parent.open = true;
    parent = parent.parentElement?.closest("details") ?? null;
  }
}

export default function CustomizationEditor({ initial, version, action }: {
  initial: UiCustomization; version: number; action: (f: FormData) => void | Promise<void>;
}) {
  const [ui, setUi] = useState(initial);
  const set = <K extends keyof UiCustomization>(key: K, value: UiCustomization[K]) => setUi(old => ({ ...old, [key]: value }));
  const size = (key: "headerHeight" | "bottomHeight" | "headerLogoSize" | "sidebarLogoSize", title: string, min: number, max: number) =>
    <label className="f">{title} (px)<input type="number" min={min} max={max} required value={ui[key]}
      onChange={e => set(key, Number(e.target.value))} /></label>;
  return <form action={action} onInvalidCapture={revealInvalidSection}>
    <input type="hidden" name="version" value={version} />
    <input type="hidden" name="settings" value={JSON.stringify(ui)} />
    <details className="box sec customization-section">
      <summary><h2>Header</h2></summary>
      <div className="form sec">
        {size("headerHeight", "Header height", 48, 160)}
        {size("headerLogoSize", "Header logo height", 20, 140)}
        <p className="small mut full">The header logo fits within the header height. The company color remains on the header and bottom bar.</p>
      </div>
    </details>
    <section className="box sec form"><h2 className="full">Phone app customization</h2>
      <label className="f">App name<input required maxLength={60} value={ui.appName} onChange={e => set("appName", e.target.value)} /></label>
      <label className="f">Short name<input required maxLength={20} value={ui.appShortName} onChange={e => set("appShortName", e.target.value)} /></label>
      <label className="f">App theme color<input type="color" value={ui.appThemeColor} onChange={e => set("appThemeColor", e.target.value)} /></label>
      <p className="small mut full">These settings appear in the phone’s install experience. Set the app icon in Platform logos.</p>
    </section>
    <MenuEditor kind="side" value={ui.side} onChange={v => set("side", v)}>
      {size("sidebarLogoSize", "Sidebar logo height", 20, 140)}
    </MenuEditor>
    <MenuEditor kind="bottom" value={ui.bottom} onChange={v => set("bottom", v)}>
      {size("bottomHeight", "Bottom bar height", 44, 120)}
    </MenuEditor>
    <button className="btn pri">Save customization</button>
    <button type="button" className="btn ghost" onClick={() => setUi({ ...DEFAULT_UI })}>Reset settings to defaults</button>
  </form>;
}
