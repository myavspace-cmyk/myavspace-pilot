import type { SupabaseClient } from "@supabase/supabase-js";
export const RECORD_TYPES = ["offers","events","staffing_requests","tasks","jobs","quote_requests","rental_offers","change_requests","inventory_items","posts","support_tickets"] as const;
type RecordType = typeof RECORD_TYPES[number];
const columns: Record<RecordType,string> = {
  offers:"id,request_id,event_id,status,call_time,hours,location",
  events:"id,name,start_date,end_date,status,planner_org,production_org,labor_org",
  staffing_requests:"id,event_id,position,work_date,call_time,hours,headcount,status,labor_org",
  tasks:"id,org_id,event_id,title,owner,due,done",
  jobs:"id,org_id,title,job_type,location,status",
  quote_requests:"id,brief_id,production_org,status",
  rental_offers:"id,request_id,vendor_org,status",
  change_requests:"id,event_id,title,status",
  inventory_items:"id,org_id,name,department_id,quantity,active",
  posts:"id,org_id,kind,audience,title,event_id,pinned",
  support_tickets:"id,number,kind,subject,status",
};
export function isRecordType(v: unknown): v is RecordType {
  return typeof v === "string" && (RECORD_TYPES as readonly string[]).includes(v);
}
// Limit results to the caller's own records or current organizations, with RLS still active.
export async function actionContext(sb: SupabaseClient, user: string, type: RecordType) {
  if (type === "offers") {
    const r = await sb.from(type).select(columns[type]).eq("freelancer_id",user).order("sent_at",{ ascending: false }).limit(50);
    return r.error ? null : r.data;
  }
  if (type === "support_tickets") {
    const r = await sb.from(type).select(columns[type]).eq("requester",user).order("created_at",{ ascending: false }).limit(50);
    return r.error ? null : r.data;
  }
  const m = await sb.from("memberships").select("org_id").eq("user_id",user);
  if (m.error) return null;
  const orgs = (m.data ?? []).map(x => x.org_id as string).filter(x => /^[0-9a-f-]{36}$/i.test(x));
  if (!orgs.length) return [];
  if (type === "events") {
    const r = await sb.from(type).select(columns[type]).or(["planner_org","production_org","labor_org"]
      .map(k => k + ".in.(" + orgs.join(",") + ")").join(",")).limit(50);
    return r.error ? null : r.data;
  }
  if (type === "staffing_requests" || type === "change_requests") {
    const events = await sb.from("events").select("id").or(["planner_org","production_org","labor_org"]
      .map(k => k + ".in.(" + orgs.join(",") + ")").join(",")).limit(200);
    if (events.error) return null;
    const ids = (events.data ?? []).map(x => x.id as string);
    if (!ids.length) return [];
    const r = await sb.from(type).select(columns[type]).in("event_id",ids).limit(50);
    return r.error ? null : r.data;
  }
  const field = type === "quote_requests" ? "production_org" : type === "rental_offers" ? "vendor_org" : "org_id";
  const r = await sb.from(type).select(columns[type]).in(field,orgs).limit(50);
  return r.error ? null : r.data;
}
