export const CLIENT_TYPES = {
  production: "Production",
  labor: "Labor Provider",
  planner: "Event Planner",
} as const;

export type ClientType = keyof typeof CLIENT_TYPES;
export type DirectoryClient = { id: string; name: string; email: string; category: string };
export const CLIENT_PAGE_SIZE = 25;

export function clientType(value: string | undefined): ClientType | "all" {
  return value && Object.hasOwn(CLIENT_TYPES, value) ? value as ClientType : "all";
}

export function clientQuery(value: string | undefined): string {
  return (value ?? "").trim().slice(0, 120);
}

function normalized(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase("en").trim();
}

export function matchesClient(client: DirectoryClient, query: string, type: ClientType | "all"): boolean {
  if (!Object.hasOwn(CLIENT_TYPES, client.category)) return false;
  if (type !== "all" && client.category !== type) return false;
  const terms = normalized(clientQuery(query)).split(/\s+/).filter(Boolean);
  const haystack = normalized([client.name, client.email, CLIENT_TYPES[client.category as ClientType]].join(" "));
  return terms.every(term => haystack.includes(term));
}

export function clientPage<T>(items: T[], rawPage: string | undefined) {
  const requested = rawPage && /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
  const pages = Math.max(1, Math.ceil(items.length / CLIENT_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.isSafeInteger(requested) ? requested : 1));
  return { items: items.slice((page - 1) * CLIENT_PAGE_SIZE, page * CLIENT_PAGE_SIZE), page, pages, total: items.length };
}


export function clientFilterUrl(staffId: string, query: string, type: string): string {
  const params = new URLSearchParams({ staff: staffId });
  const cleaned = clientQuery(query);
  const selected = clientType(type);
  if (cleaned) params.set("client_q", cleaned);
  if (selected !== "all") params.set("client_type", selected);
  return "/admin/account-executives?" + params.toString();
}
