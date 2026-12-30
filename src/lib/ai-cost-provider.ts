import { costWindow, parseCostBuckets, type CostReport } from "@/lib/ai-cost-report";

// The administrative key never reaches the browser. Use a dedicated AI project.
export async function readAiCosts(window: ReturnType<typeof costWindow>): Promise<
  { status: "ok"; report: CostReport } | { status: "unconfigured" | "error" }
> {
  const key = process.env.OPENAI_COSTS_ADMIN_KEY;
  const project = process.env.OPENAI_AI_PROJECT_ID;
  if (!key || !project || !/^proj_[a-zA-Z0-9_-]+$/.test(project)) return { status: "unconfigured" };
  const days: CostReport["days"] = [];
  const seen = new Set<string>();
  let page: string | undefined;
  try {
    const signal = AbortSignal.timeout(15_000);
    for (let i = 0; i < 10; i++) {
      const url = new URL("https://api.openai.com/v1/organization/costs");
      url.searchParams.set("start_time", String(window.start));
      url.searchParams.set("end_time", String(window.end));
      url.searchParams.set("bucket_width", "1d");
      url.searchParams.set("limit", "180");
      url.searchParams.append("project_ids[]", project);
      url.searchParams.append("group_by[]", "project_id");
      if (page) url.searchParams.set("page", page);
      const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store", signal });
      if (!res.ok) return { status: "error" };
      const body = await res.json() as { data?: unknown; has_more?: unknown; next_page?: unknown };
      const parsed = parseCostBuckets(body.data, project);
      if (!parsed || typeof body.has_more !== "boolean") return { status: "error" };
      days.push(...parsed);
      if (!body.has_more) {
        days.sort((a, b) => a.start - b.start);
        const total = days.reduce((sum, d) => sum + d.amount, 0);
        return Number.isFinite(total) ? { status: "ok", report: { days, total, currency: "usd" } } : { status: "error" };
      }
      if (typeof body.next_page !== "string" || !body.next_page || seen.has(body.next_page)) return { status: "error" };
      page = body.next_page;
      seen.add(page);
    }
  } catch { /* Do not expose provider responses or credentials to the UI. */ }
  return { status: "error" };
}
