export const STAGES = {
  prospect: "Prospect", qualified: "Qualified", discovery: "Discovery", proposal: "Proposal",
  negotiation: "Negotiation", won: "Closed won", lost: "Closed lost",
} as const;
export type Line = { description: string; quantity: string; unit_price: string };
export const uuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export function quoteLines(input: string): Line[] {
  const lines = input.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length || lines.length > 50) throw new Error("Enter 1 to 50 quote lines.");
  return lines.map(line => {
    const [description, quantity, unit_price, ...extra] = line.split("|").map(s => s.trim());
    if (extra.length || !description || description.length > 200 ||
      !/^\d{1,5}(\.\d{1,2})?$/.test(quantity ?? "") || !/^\d{1,10}(\.\d{1,2})?$/.test(unit_price ?? "") ||
      Number(quantity) <= 0 || Number(quantity) > 10000 || Number(unit_price) <= 0 || Number(unit_price) > 1000000000)
      throw new Error("Use description | quantity | unit price for each line.");
    return { description, quantity, unit_price };
  });
}
export const lineText = (lines: Line[]) => lines.map(l => l.description + " | " + l.quantity + " | " + l.unit_price).join("\n");
export function percentBps(s: string): number {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) throw new Error("Enter a percentage from 0 to 100.");
  const n = Math.round(Number(s) * 100);
  if (n > 10000) throw new Error("Enter a percentage from 0 to 100.");
  return n;
}
export const money = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString("en-US", { style: "currency", currency: "USD" });
