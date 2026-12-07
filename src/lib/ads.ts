// Shapes returned by the advertising admin functions, and labels.
export type Stats = { impressions: number; clicks: number; viewers: number; ctr: number };
export type Campaign = { id: string; advertiser_id: string; agreement_id: string | null; name: string; headline: string; body: string | null; cta_label: string; url: string;
  logo_url: string | null; image_url: string | null; mobile_image_url: string | null; video_url: string | null; placements: string[]; starts_on: string | null; ends_on: string | null;
  status: string; priority: number; weight: number; max_impressions: number | null; freq_cap_day: number | null; pricing_model: string; rate: number; budget: number | null;
  target_categories: string[]; target_plans: string[]; target_departments: string[]; target_positions: string[]; target_markets: string[]; target_industries: string[];
  advertiser: string; live: boolean; stats: Stats; stats30: Stats };
export type Ads = {
  advertisers: { id: string; company: string; industry: string | null; status: string; campaigns: number; booked: number; outstanding: number }[];
  campaigns: Campaign[];
  placements: { key: string; name: string; description: string | null; enabled: boolean; desktop_w: number | null; desktop_h: number | null; mobile_w: number | null; mobile_h: number | null;
    rendered: boolean; impressions30: number; clicks30: number }[];
  packages: { id: string; name: string; model: string; price: number; placements: string[]; description: string | null; active: boolean }[];
  totals: { booked: number; invoiced: number; paid: number; impressions30: number; clicks30: number };
  targets: { departments: { id: string; name: string }[] | null; positions: { id: string; name: string }[] | null; plans: { code: string; name: string; acct: string }[] | null };
};
export const MODEL: Record<string, string> = { daily: "Per day", weekly: "Per week", monthly: "Per month", fixed: "Fixed campaign price", cpm: "Per 1,000 impressions (CPM)",
  cpc: "Per click (CPC)", featured: "Featured advertiser", exclusive: "Exclusive sponsorship" };
