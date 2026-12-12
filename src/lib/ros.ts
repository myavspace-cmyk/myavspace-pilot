// Run of show text format (feature "ros", ships off). One item per line:
//   09:00-10:30 Opening keynote #segment @A1 // notes
//   23:00-02:00+ Strike #strike          ("+" = ends the next day)
//   01:30b Second 1:30 AM after the clock change ("a"/"b" after a time = first/second occurrence on a DST change day)
// Times are local wall-clock times in the show's time zone. Parsed and validated here; the database validates again.
export const ROS_KINDS = ["segment", "cue", "break", "doors", "rehearsal", "load_in", "strike"] as const;
export type RosItem = { starts: string; ends: string | null; ends_next_day: boolean; start_fold: 0 | 1; end_fold: 0 | 1; kind: string; title: string; owner_position: string | null; notes: string | null };
const T = /^([01]?\d|2[0-3]):([0-5]\d)([ab])?$/;
const fold = (x?: string): 0 | 1 => (x === "b" ? 1 : 0);
const hm = (m: RegExpMatchArray) => `${m[1].padStart(2, "0")}:${m[2]}`;

export function parseRos(text: string): { items: RosItem[]; errors: string[] } {
  const items: RosItem[] = []; const errors: string[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 300) return { items: [], errors: ["Up to 300 items per room and day."] };
  lines.forEach((line, i) => {
    const n = i + 1;
    const m = /^(\S+?)(?:-(\S+?)(\+)?)?\s+(.+)$/.exec(line);
    if (!m) { errors.push(`Line ${n}: start with a time, like "09:00-10:30 Opening keynote".`); return; }
    const s = T.exec(m[1]); const e = m[2] ? T.exec(m[2]) : null;
    if (!s || (m[2] && !e)) { errors.push(`Line ${n}: times look like 09:00 or 9:00 (24-hour).`); return; }
    let rest = m[4]; let notes: string | null = null; let kind = "segment"; let owner: string | null = null;
    const c = rest.indexOf("//"); if (c >= 0) { notes = rest.slice(c + 2).trim() || null; rest = rest.slice(0, c).trim(); }
    rest = rest.replace(/(^|\s)#(\w+)/g, (_x, sp, k) => { if ((ROS_KINDS as readonly string[]).includes(k)) { kind = k; return sp; } errors.push(`Line ${n}: unknown type #${k}.`); return sp; });
    rest = rest.replace(/(^|\s)@(\S{1,40})/g, (_x, sp, o) => { owner = o; return sp; }).trim();
    if (errors.some((x) => x.startsWith(`Line ${n}:`))) return;
    if (!rest || rest.length > 140) { errors.push(`Line ${n}: a title of 1 to 140 characters is required.`); return; }
    if (notes && notes.length > 2000) { errors.push(`Line ${n}: notes are too long.`); return; }
    const starts = hm(s), ends = e ? hm(e) : null, next = !!m[3];
    if (next && !ends) { errors.push(`Line ${n}: "+" needs an end time.`); return; }
    // Same day: the end must come later in real time. On a clock-change day an earlier wall time can still be later
    // ("01:30-01:10b" = first 1:30 to second 1:10); the database resolves both to instants and checks again.
    if (ends && !next && ends <= starts && !(fold(e?.[3]) > fold(s[3]))) { errors.push(`Line ${n}: the end is before the start. Add "+" if it ends the next day.`); return; }
    items.push({ starts, ends, ends_next_day: next, start_fold: fold(s[3]), end_fold: e ? fold(e[3]) : 0, kind, title: rest, owner_position: owner, notes });
  });
  return { items, errors };
}

/** Back to text for the editor. */
export function formatRos(items: { starts: string; ends: string | null; ends_next_day: boolean; start_fold: number; end_fold: number; kind: string; title: string; owner_position: string | null; notes: string | null }[]) {
  const t = (x: string, f: number) => x.slice(0, 5) + (f ? "b" : "");
  return items.map((i) => `${t(i.starts, i.start_fold)}${i.ends ? `-${t(i.ends, i.end_fold)}${i.ends_next_day ? "+" : ""}` : ""} ${i.title}${i.kind !== "segment" ? ` #${i.kind}` : ""}${i.owner_position ? ` @${i.owner_position}` : ""}${i.notes ? ` // ${i.notes}` : ""}`).join("\n");
}

/** Database errors to plain messages. */
export function rosError(m: string) {
  if (/ROS_CONFLICT/.test(m)) return "Someone changed this room's run of show. Reload to see their changes, then edit again.";
  if (/ROS_GAP/.test(m)) return m.replace(/^.*ROS_GAP:\s*/, "This time doesn't exist: ");
  if (/off/i.test(m)) return "Run of show is switched off.";
  if (/Detach them first/.test(m)) return "Crew requests use this room. Tick \"also clear crew assignments\" to remove it.";
  if (/Only a production admin/.test(m)) return "Only a production admin can change sharing or the time zone.";
  if (/not on this show/.test(m)) return "That company isn't on this show.";
  if (/Unknown time zone/.test(m)) return "Choose a time zone from the list.";
  if (/not found/i.test(m)) return "That room or crew position no longer exists. Reload the page.";
  if (/Not allowed|production company/i.test(m)) return "You can't edit this run of show.";
  return "Couldn't save the run of show. Check the times and try again.";
}

/** CSV import (same rules as the text editor). Columns: start, end, title, type, owner, notes; header row optional.
 *  start/end like 09:00 or 01:30b; end "02:00+" ends the next day. RFC 4180 quoting. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
export function parseRosCsv(text: string): { items: RosItem[]; errors: string[] } {
  if (text.length > 200_000) return { items: [], errors: ["The file is too large (up to 200 KB)."] };
  let rows = parseCsv(text);
  if (rows[0] && /^start$/i.test(rows[0][0]?.trim() ?? "")) rows = rows.slice(1);
  if (rows.length > 300) return { items: [], errors: ["Up to 300 items per room and day."] };
  const items: RosItem[] = []; const errors: string[] = [];
  rows.forEach((r, i) => {
    const n = i + 1, [st = "", en = "", title = "", kind = "", owner = "", notes = ""] = r.map((c) => c.trim());
    const s = T.exec(st), next = en.endsWith("+"), e = en ? T.exec(next ? en.slice(0, -1) : en) : null;
    if (!s || (en && !e)) { errors.push(`Row ${n}: times look like 09:00 or 9:00 (24-hour).`); return; }
    if (!title || title.length > 140) { errors.push(`Row ${n}: a title of 1 to 140 characters is required.`); return; }
    const k = kind ? kind.toLowerCase().replace(/[\s-]/g, "_") : "segment";
    if (!(ROS_KINDS as readonly string[]).includes(k)) { errors.push(`Row ${n}: unknown type "${kind}".`); return; }
    if (owner.length > 40 || notes.length > 2000) { errors.push(`Row ${n}: owner or notes too long.`); return; }
    const starts = hm(s), ends = e ? hm(e) : null;
    if (next && !ends) { errors.push(`Row ${n}: "+" needs an end time.`); return; }
    if (ends && !next && ends <= starts && !(fold(e?.[3]) > fold(s[3]))) { errors.push(`Row ${n}: the end is before the start. Add "+" if it ends the next day.`); return; }
    items.push({ starts, ends, ends_next_day: next, start_fold: fold(s[3]), end_fold: e ? fold(e[3]) : 0, kind: k, title, owner_position: owner || null, notes: notes || null });
  });
  return { items, errors };
}
