import type { SupabaseClient } from "@supabase/supabase-js";
import { lookupIntent, lookupWindow, type LookupIntent } from "./ai-account-intent";
import { orgFinanceAccess } from "./finance-access";

type Org = { org_id: string; orgs: { kind: string } | null };
type Result = { handled: false } | { handled: true; answer: string };
const say = (answer: string): Result => ({ handled: true, answer });
const unavailable = () => say("I couldn't verify access to that information. Please check the relevant page and try again.");
const clean = (v: unknown) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 100) : "";
const list = (title: string, rows: string[], page: string) =>
  title + (rows.length ? "\n" + rows.slice(0, 20).map(s => "• " + s).join("\n") : "\nNo matching records found.")
  + (rows.length > 20 ? "\nShowing the first 20. Open the page for more." : "") + "\n" + page;

// Uses the caller's session client throughout. No service key, arbitrary SQL,
// model-selected IDs or writes. Record contents never enter a provider prompt.
export async function accountLookup(sb: SupabaseClient, userId: string, input: string, advanced: boolean): Promise<Result> {
  const intent = lookupIntent(input);
  if (!intent) return { handled: false };
  try {
    if (intent === "admin_usage") {
      if (/\b(last|previous|year|week|yesterday)\b/.test(input.toLowerCase()))
        return say("I can summarize AI usage for the current UTC month. Open /admin/ai-costs for reporting.");
      const a = await sb.rpc("my_admin");
      const admin = (a.data as { role: string; state: string; permissions: string[] }[] | null)?.[0];
      if (a.error || !admin || admin.state !== "ok" || (admin.role !== "super_admin" && !admin.permissions.includes("billing"))) return unavailable();
      const r = await sb.rpc("ai_usage_admin_summary");
      const v = r.data as { month_start: string; member_accounts: number; voice_seconds: number; messages: number } | null;
      if (r.error || !v || ![v.member_accounts, v.voice_seconds, v.messages].every(n => Number.isSafeInteger(n) && n >= 0)) return unavailable();
      return say("AI usage since " + clean(v.month_start) + " UTC: " + v.member_accounts + " member accounts, "
        + Math.ceil(v.voice_seconds / 60) + " recorded voice minutes and " + v.messages + " messages. Open /admin/ai-costs for details.");
    }
    const clock = await sb.rpc("pilot_today");
    if (clock.error || typeof clock.data !== "string") return unavailable();
    const window = lookupWindow(input, clock.data);
    if (!window) return say("Please use today, tomorrow, this week, next week, this month or one date in YYYY-MM-DD format.");
    const { start, end } = window;
    const period = start === end ? start : start + " to " + end;
    const personal = async (): Promise<Result> => {
      const q = await sb.from("offers")
        .select("status, events(name), staffing_requests!inner(position,work_date,call_time)")
        .eq("freelancer_id", userId).in("status", ["confirmed", "sent"])
        .gte("staffing_requests.work_date", start).lte("staffing_requests.work_date", end)
        .order("work_date", { referencedTable: "staffing_requests" }).limit(21);
      if (q.error) return unavailable();
      const rows = (q.data ?? []) as unknown as { status: string; events: { name: string } | null;
        staffing_requests: { position: string; work_date: string; call_time: string } | null }[];
      return say(list("Your calls and offers, " + period, rows.filter(r => r.staffing_requests).map(r => {
        const s = r.staffing_requests!;
        return [clean(s.work_date), clean(s.call_time), clean(r.events?.name) || "Show", clean(s.position), clean(r.status)].filter(Boolean).join(" · ");
      }), "Open /schedule for your calendar."));
    };
    if (intent === "personal_schedule") return personal();
    const m = await sb.from("memberships").select("org_id, orgs(kind)").eq("user_id", userId).order("org_id");
    if (m.error) return unavailable();
    const orgs = (m.data ?? []) as unknown as Org[];
    if (intent === "schedule" && orgs.length === 0) return personal();
    if (orgs.length !== 1 || !orgs[0].orgs) return say("For company lookups, use a single company workspace. I can still look up your personal schedule.");
    const org = orgs[0], kind = org.orgs!.kind;
    if (kind === "production" || kind === "labor") {
      const tech = await sb.rpc("is_inhouse_tech", { p_org: org.org_id });
      if (tech.error || typeof tech.data !== "boolean") return unavailable();
      if (tech.data === true) {
        if (intent === "schedule") return personal();
        return say("That company information is restricted to authorized office staff. I can look up your own schedule.");
      }
    }
    if (!advanced) return say("Company lookups require advanced assistance on your plan. Your personal schedule is still available.");
    if (intent === "quotes") {
      if (kind !== "planner" && kind !== "production") return say("Quote requests are available to planner and production office accounts.");
      if (kind === "production" && !(await orgFinanceAccess(sb, org.org_id)).read) return unavailable();
      let q = sb.from("quote_requests").select("status, briefs!inner(title,planner_org,start_date,end_date)")
        .order("created_at", { ascending: false }).limit(21);
      q = kind === "planner" ? q.eq("briefs.planner_org", org.org_id) : q.eq("production_org", org.org_id);
      if (/\b(pending|awaiting|unanswered|open)\b/i.test(input)) q = q.in("status", ["requested", "quoted"]);
      if (/\b(today|tomorrow|week|month|\d{4}-\d{2}-\d{2})\b/i.test(input))
        q = q.gte("briefs.end_date", start).lte("briefs.start_date", end);
      const r = await q;
      if (r.error) return unavailable();
      const rows = (r.data ?? []) as unknown as { status: string; briefs: { title: string } | null }[];
      return say(list("Recent quote request statuses", rows.map(x => [clean(x.briefs?.title) || "Request", clean(x.status)].join(" · ")), "Open /requests for details."));
    }
    if (intent === "schedule" && kind === "planner") {
      const r = await sb.from("events").select("name,start_date,end_date,status").eq("planner_org", org.org_id)
        .gte("end_date", start).lte("start_date", end).order("start_date").limit(21);
      if (r.error) return unavailable();
      const events = (r.data ?? []) as unknown as { start_date: string; name: string; status: string }[];
      return say(list("Your company's events, " + period, events.map(e =>
        [clean(e.start_date), clean(e.name), clean(e.status)].join(" · ")), "Open / for your dashboard calendar."));
    }
    if ((intent !== "crew" && intent !== "vacancies" && intent !== "schedule") || (kind !== "production" && kind !== "labor"))
      return say("That lookup is unavailable for this workspace. Try your personal schedule or open the relevant page.");
    let q = sb.from("staffing_requests").select("event_id,position,work_date,call_time,status,events!inner(name,production_org)")
      .gte("work_date", start).lte("work_date", end).order("work_date").limit(101);
    q = kind === "production" ? q.eq("events.production_org", org.org_id) : q.eq("labor_org", org.org_id).neq("status", "draft");
    const r = await q;
    if (r.error) return unavailable();
    const requests = (r.data ?? []) as unknown as { event_id: string; position: string; work_date: string;
      call_time: string; status: string; events: { name: string } | null }[];
    if (requests.length > 100) return say("Too many staffing requests match. Please narrow the date range to one day.");
    if (intent === "vacancies") {
      const open = requests.filter(x => x.status !== "filled");
      return say(list("Staffing requests not marked filled, " + period, open.map(x =>
        [clean(x.work_date), clean(x.events?.name), clean(x.position), clean(x.status)].join(" · ")),
        "Open /schedule to verify current staffing."));
    }
    const ids = [...new Set(requests.map(x => x.event_id))];
    if (ids.length > 20) return say("Too many shows match. Please narrow the date range to one day.");
    const rosters = await Promise.all(ids.map(async id => {
      let roster = sb.rpc("event_roster", { p_event: id }).gte("work_date", start).lte("work_date", end);
      if (kind === "labor") roster = roster.eq("team_org", org.org_id);
      const result = await roster.limit(101);
      return { id, ...result };
    }));
    if (rosters.some(x => x.error)) return unavailable();
    const titles = new Map(requests.map(x => [x.event_id, clean(x.events?.name)]));
    const names = rosters.flatMap(x => ((x.data ?? []) as { work_date: string; call_time: string; position: string; crew_name: string; status: string }[])
      .map(row => ({ ...row, show: titles.get(x.id) ?? "Show" })))
      .filter(x => x.status === "confirmed" || x.status === "change pending")
      .sort((a, b) => a.work_date.localeCompare(b.work_date));
    return say(list("Confirmed crew assignments, " + period, names.map(x =>
      [clean(x.work_date), clean(x.call_time), x.show, clean(x.position), clean(x.crew_name), clean(x.status)].join(" · ")),
      "Open /schedule for the crew calendar."));
  } catch { return unavailable(); }
}
