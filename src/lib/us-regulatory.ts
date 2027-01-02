// Public Federal Register search results and editorial resource labels for U.S. Regulatory.
// The feed is a discovery aid. Document type alone does not establish an effective date.
export const BRIEF_PREFIX = "U.S. Regulatory | ";
export const TOPICS = [
  { id: "classification", label: "Independent contractor classification", term: "independent contractor", review: "Review actual control, opportunity for profit or loss, and state classification tests before assigning crew." },
  { id: "compensation", label: "Workers’ compensation", term: "workers compensation", review: "Confirm coverage and applicable state requirements with your broker before dispatching crew." },
  { id: "payroll", label: "Payroll and wage compliance", term: "employment tax withholding", review: "Check payroll withholding, reporting and deposit settings with your payroll provider." },
  { id: "wages", label: "Wages and overtime", term: "overtime pay", review: "Review hours across assignments and applicable federal and state overtime rules." },
] as const;

export type RegisterDocument = {
  document_number: string;
  title: string;
  type: string;
  publication_date: string;
  html_url: string;
  agencies: { name: string }[];
};

export function registerUrl(term: string, end: Date) {
  const start = new Date(end.getTime() - 7 * 86400000);
  const url = new URL("https://www.federalregister.gov/api/v1/documents.json");
  url.searchParams.set("per_page", "12");
  url.searchParams.set("order", "newest");
  url.searchParams.set("conditions[term]", term);
  url.searchParams.set("conditions[publication_date][gte]", start.toISOString().slice(0, 10));
  url.searchParams.set("conditions[publication_date][lte]", end.toISOString().slice(0, 10));
  for (const field of ["document_number", "title", "type", "publication_date", "html_url", "agencies"]) {
    url.searchParams.append("fields[]", field);
  }
  return url.toString();
}

export function validDocument(value: unknown): value is RegisterDocument {
  if (!value || typeof value !== "object") return false;
  const d = value as Partial<RegisterDocument>;
  if (typeof d.document_number !== "string" || typeof d.title !== "string" ||
      typeof d.type !== "string" || typeof d.publication_date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(d.publication_date) || typeof d.html_url !== "string") return false;
  try {
    const u = new URL(d.html_url);
    return u.protocol === "https:" && u.hostname === "www.federalregister.gov" &&
      u.pathname.startsWith("/documents/");
  } catch { return false; }
}

export async function fetchTopic(term: string, now: Date) {
  try {
    const res = await fetch(registerUrl(term, now), {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { documents: [], unavailable: true };
    const data: unknown = await res.json();
    if (!data || typeof data !== "object" || !Array.isArray((data as { results?: unknown }).results)) {
      return { documents: [], unavailable: true };
    }
    return { documents: (data as { results: unknown[] }).results.filter(validDocument).slice(0, 8), unavailable: false };
  } catch { return { documents: [], unavailable: true }; }
}
