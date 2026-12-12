// Lost-update guard for show notes without a database change: the form carries a fingerprint of the note it was
// loaded with; the save re-reads the note and refuses if it changed since (another tab or device).
export type NoteFields = { went_well: string | null; improve: string | null; remember: string | null; shared: boolean } | null;
export const noteVersion = (n: NoteFields) =>
  n ? JSON.stringify([n.went_well ?? "", n.improve ?? "", n.remember ?? "", !!n.shared]) : "none";
