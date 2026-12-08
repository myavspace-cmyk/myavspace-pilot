import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { SERIES, bucketLabel, nums, range, type Report } from "@/lib/reports";

// CSV of every Reports & Analytics series for the chosen range (one row per week or month). Admin-only; recorded in the audit log.
const cell = (x: unknown) => { const s = x === null || x === undefined ? "" : String(x); return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
export async function GET(req: NextRequest) {
  const sb = await createClient();
  const q = Object.fromEntries(req.nextUrl.searchParams.entries());
  const rg = range({ ...q, range: q.range ?? "custom" });
  const { data, error } = await sb.rpc("admin_reports", { p_from: rg.from, p_to: rg.to });
  if (error || !data) return new NextResponse("Not allowed", { status: 403 });
  const r = data as Report;
  await sb.rpc("admin_log_export", { p_what: "reports", p_count: r.buckets.length, p_filters: { from: rg.from, to: rg.to } });
  const head = [r.grain === "week" ? "Week of" : "Month", "Start date", ...SERIES.map((x) => x.label)];
  const body = r.buckets.map((b, i) => [bucketLabel(b, r.grain), b, ...SERIES.map((x) => nums(r, x.key)[i] ?? 0)].map(cell).join(","));
  const totals = ["Total", "", ...SERIES.map((x) => nums(r, x.key).reduce((a, c) => a + c, 0))].map(cell).join(",");
  const csv = [head.map(cell).join(","), ...body, totals].join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="myavspace-reports-${rg.from}-to-${rg.to}.csv"`, "Cache-Control": "no-store" } });
}
