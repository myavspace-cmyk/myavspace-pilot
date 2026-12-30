// UTC reporting windows and validation for provider-reported project costs.
export type CostDay = { start: number; amount: number };
export type CostReport = { days: CostDay[]; total: number; currency: "usd" };

export function pricingScenario(total: number, seats: string | undefined, margin: string | undefined):
  { costPerSeat: number; pricePerSeat: number } | null {
  if (!seats || !margin || !/^\d{1,7}$/.test(seats) || !/^\d{1,2}(\.\d{1,2})?$/.test(margin)) return null;
  const n = Number(seats), m = Number(margin);
  if (!Number.isFinite(total) || total < 0 || n < 1 || n > 1_000_000 || m < 0 || m > 95) return null;
  const costPerSeat = total / n;
  return { costPerSeat, pricePerSeat: costPerSeat / (1 - m / 100) };
}

export function costWindow(period: string | undefined, now = new Date()): { start: number; end: number; period: "month" | "previous" } {
  const year = now.getUTCFullYear(), month = now.getUTCMonth();
  const previous = period === "previous";
  return {
    start: Math.floor(Date.UTC(year, month - (previous ? 1 : 0), 1) / 1000),
    end: previous ? Math.floor(Date.UTC(year, month, 1) / 1000) : Math.floor(now.getTime() / 1000),
    period: previous ? "previous" : "month",
  };
}

// Reject malformed or cross-project results instead of presenting a partial total.
export function parseCostBuckets(data: unknown, projectId: string): CostDay[] | null {
  if (!Array.isArray(data) || !projectId) return null;
  const days: CostDay[] = [];
  for (const bucket of data) {
    if (!bucket || !Number.isSafeInteger(bucket.start_time) || !Array.isArray(bucket.results)) return null;
    let amount = 0;
    for (const row of bucket.results) {
      if (!row || row.project_id !== projectId || row.amount?.currency !== "usd"
        || typeof row.amount.value !== "number" || !Number.isFinite(row.amount.value)) return null;
      amount += row.amount.value;
    }
    if (!Number.isFinite(amount)) return null;
    days.push({ start: bucket.start_time, amount });
  }
  return days;
}
