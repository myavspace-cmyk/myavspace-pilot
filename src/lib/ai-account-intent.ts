export type LookupIntent = "personal_schedule" | "schedule" | "quotes" | "crew" | "vacancies" | "admin_usage";
export type DateWindow = { start: string; end: string };

// Only explicit read requests enter the account lookup path. No identifiers,
// table names or filters supplied by the model are accepted.
export function lookupIntent(input: string): LookupIntent | null {
  const s = input.toLowerCase().trim();
  if (!/^(what|which|who|when|show|list|summari[sz]e|summary|my|how many|are there|do i)\b/.test(s)) return null;
  if (/\b(send|book|cancel|delete|change|update|approve|pay|invite|assign|hire|create|edit|remove)\b/.test(s)) return null;
  if (/\b(ai|assistant)\b/.test(s) && /\b(usage|members|messages|minutes)\b/.test(s)) return "admin_usage";
  if (/\b(quote|quotes)\b/.test(s)) return "quotes";
  if (/\b(crew|positions|roles|staffing)\b/.test(s) && /\b(unfilled|vacant|vacancies|open|filling|fill|need|remaining)\b/.test(s)) return "vacancies";
  if (/\b(who|crew|staff)\b/.test(s) && /\b(assigned|assignments|working|crew|roster|staff)\b/.test(s)) return "crew";
  if (/\b(schedule|calendar|gigs|gig|calls|call|assignments|assignment|shifts|shift|shows|show|events|event)\b/.test(s))
    return /\b(my|me|i|personal)\b/.test(s) ? "personal_schedule" : "schedule";
  return null;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
function date(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && iso(d) === s ? d : null;
}
function add(d: Date, n: number) { return new Date(d.getTime() + n * 86400000); }

export function lookupWindow(input: string, today: string): DateWindow | null {
  const d = date(today);
  if (!d) return null;
  const s = input.toLowerCase();
  const dates = s.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  if (dates.length) {
    const explicit = dates.length === 1 ? date(dates[0]) : null;
    return explicit ? { start: iso(explicit), end: iso(explicit) } : null;
  }
  if (/\b(tomorrow)\b/.test(s)) return { start: iso(add(d, 1)), end: iso(add(d, 1)) };
  if (/\b(today)\b/.test(s)) return { start: today, end: today };
  if (/\b(this|next) week\b/.test(s)) {
    const sunday = add(d, -d.getUTCDay() + (/\bnext week\b/.test(s) ? 7 : 0));
    return { start: iso(sunday), end: iso(add(sunday, 6)) };
  }
  if (/\bthis month\b/.test(s)) {
    const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
    const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
    return { start: iso(start), end: iso(end) };
  }
  // Avoid silently answering the wrong period for unsupported date language.
  if (/\b(yesterday|last|previous|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|month|week|between|until|since)\b/.test(s)) return null;
  if (/\bnext\b/.test(s) && !/\bnext (show|assignment|shift|gig|call|event)\b/.test(s)) return null;
  return { start: today, end: iso(add(d, 13)) };
}
