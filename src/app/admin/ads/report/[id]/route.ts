import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Downloadable advertiser performance report (CSV): totals, by day, by placement and by audience type. No personal data.
type R = { campaign: { name: string; advertiser: string; starts_on: string | null; ends_on: string | null; pricing_model: string; rate: number; budget: number | null } | null;
  totals: { impressions: number; clicks: number; viewers: number; ctr: number }; spend: number | null;
  by_day: { day: string; impressions: number; clicks: number }[]; by_placement: { placement: string; impressions: number; clicks: number }[];
  by_category: { category: string; impressions: number; clicks: number }[] };
const cell = (x: unknown) => { const s = x === null || x === undefined ? "" : String(x); return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
const ctr = (i: number, c: number) => (i ? ((c * 100) / i).toFixed(2) + "%" : "0%");

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_campaign_report", { p_id: id });
  const r = data as R | null;
  if (error || !r?.campaign) return new NextResponse("Not allowed", { status: 403 });
  const rows: unknown[][] = [
    ["Campaign", r.campaign.name], ["Advertiser", r.campaign.advertiser], ["Dates", `${r.campaign.starts_on ?? "start"} to ${r.campaign.ends_on ?? "open"}`],
    ["Impressions", r.totals.impressions], ["Clicks", r.totals.clicks], ["Click-through rate", `${r.totals.ctr}%`], ["Unique viewers", r.totals.viewers],
    ["Pricing", r.campaign.pricing_model], ["Spend", r.spend ?? "flat (see agreement)"], ["Budget", r.campaign.budget ?? ""], [],
    ["Day", "Impressions", "Clicks", "CTR"], ...r.by_day.map((d) => [d.day, d.impressions, d.clicks, ctr(d.impressions, d.clicks)]), [],
    ["Placement", "Impressions", "Clicks", "CTR"], ...r.by_placement.map((d) => [d.placement, d.impressions, d.clicks, ctr(d.impressions, d.clicks)]), [],
    ["Audience type", "Impressions", "Clicks", "CTR"], ...r.by_category.map((d) => [d.category, d.impressions, d.clicks, ctr(d.impressions, d.clicks)]),
  ];
  const csv = rows.map((x) => x.map(cell).join(",")).join("\r\n");
  const name = r.campaign.name.replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "-") || "campaign";
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-report.csv"`, "Cache-Control": "no-store" } });
}
