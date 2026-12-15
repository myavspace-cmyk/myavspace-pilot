// Lost-update guard for show notes: the form carries the version of the note it was loaded with (its updated_at,
// exactly as the database returned it, or "none" when there was no note). save_show_note_checked compares it in
// the same transaction as the write, so a stale or simultaneous save is refused instead of overwriting.
// Keep the string as-is: converting through Date would drop microseconds and refuse every save.
export type NoteVersioned = { updated_at?: string | null } | null;
export const noteVersion = (n: NoteVersioned) => (n?.updated_at ? n.updated_at : "none");
// What the form may send back: "none" or a timestamp (anything else is refused before reaching the database).
export const parseNoteVersion = (s: string): { ok: true; was: string | null } | { ok: false } =>
  s === "none" ? { ok: true, was: null } : /^\d{4}-\d{2}-\d{2}[T ][\d:.]+([+-]\d{2}(:?\d{2})?|Z)?$/.test(s) ? { ok: true, was: s } : { ok: false };
