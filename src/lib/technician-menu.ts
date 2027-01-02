// The seven links shown in the personal technician menu.
export const TECHNICIAN_MENU = ["/bulletin", "/tasks", "/classes", "/gigs", "/jobs", "/invoices", "/quiz"] as const;

export function isTechnicianMenuItem(href: string): boolean {
  return (TECHNICIAN_MENU as readonly string[]).includes(href.split("?")[0]);
}

/** Group the links at their first existing position, preserving their order. */
export function splitTechnicianItems<T extends { href: string } | [string, ...unknown[]]>(items: T[]) {
  const href = (item: T) => "href" in item ? item.href : item[0];
  const first = items.findIndex((item) => isTechnicianMenuItem(href(item)));
  if (first < 0) return { before: items, group: [] as T[], after: [] as T[] };
  return {
    before: items.slice(0, first),
    group: items.filter((item) => isTechnicianMenuItem(href(item))),
    after: items.slice(first).filter((item) => !isTechnicianMenuItem(href(item))),
  };
}
