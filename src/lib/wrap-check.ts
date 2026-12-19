// Wrap verification (read-only, ships with consistency_checks). After the show: is all own gear back, is damage noted,
// and has every booked rental been returned? Rentals are marked delivered/returned by the rental company; we only read.
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export type WrapItem = { id: string; level: "warn" | "info"; text: string };
export type WrapInput = { today: string; end: string;
  gear: { qty: number; status: string }[];                              // this show's gear lines
  rentals: { id: string; vendor: string; end_date: string; status: string; summary: string }[] }; // booked offers only
const OUT = ["planned", "pulled", "packed", "loaded"];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function wrapVerification(i: WrapInput): { ended: boolean; complete: boolean; items: WrapItem[] } {
  const ended = i.end < i.today;                                      // the day after the last show day
  const items: WrapItem[] = [];
  if (!ended) return { ended, complete: false, items };
  const out = i.gear.filter((l) => OUT.includes(l.status)).reduce((a, l) => a + Number(l.qty), 0);
  const dmg = i.gear.filter((l) => l.status === "damaged").reduce((a, l) => a + Number(l.qty), 0);
  if (out) items.push({ id: "wrap-gear-out", level: "warn", text: `${plural(out, "gear unit")} not checked back in after the show` });
  if (dmg) items.push({ id: "wrap-damaged", level: "info", text: `${plural(dmg, "gear unit")} marked damaged: arrange repair or replacement` });
  for (const r of i.rentals) {
    if (r.status === "returned") continue;
    if (r.status === "accepted" && r.end_date < i.today)
      items.push({ id: `wrap-rental-nodeliver-${r.id}`, level: "warn", text: `Rental from ${r.vendor} (${r.summary}) was never marked delivered. Confirm with them whether it arrived and was returned` });
    else if (r.status === "delivered" && r.end_date < i.today)
      items.push({ id: `wrap-rental-late-${r.id}`, level: "warn", text: `Rental from ${r.vendor} (${r.summary}) was due back ${r.end_date} and isn't marked returned` });
    else if (r.status === "delivered" && r.end_date <= addDays(i.today, 1))
      items.push({ id: `wrap-rental-due-${r.id}`, level: "info", text: `Rental from ${r.vendor} (${r.summary}) is due back ${r.end_date}` });
  }
  return { ended, complete: !items.some((x) => x.level === "warn"), items };
}
