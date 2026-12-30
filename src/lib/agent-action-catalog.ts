// Each entry maps to one existing user-facing RPC. There is no arbitrary RPC or SQL tool.
type Field = "uuid" | "uuid?" | "text" | "text?" | "boolean" | "integer" | "number" | "date" | "date?" | "time" | "lines";
type Definition = { fields: Record<string, Field>; review: boolean };
const d = (fields: Record<string, Field>, review = false): Definition => ({ fields, review });
export const ACTIONS: Record<string, Definition> = {
  respond_offer: d({ offer:"uuid", accept:"boolean" }, true),
  respond_call_change: d({ offer:"uuid", can_make:"boolean" }),
  change_call: d({ offer:"uuid", call:"time", hours:"number", location:"text", reason:"text" }),
  send_offer: d({ request:"uuid", freelancer:"uuid", pay:"number" }, true),
  route_staffing: d({ request:"uuid", labor_org:"uuid" }),
  split_staffing: d({ request:"uuid", labor_org:"uuid", count:"integer" }),
  release_staffing: d({ request:"uuid", count:"integer", note:"text" }),
  assign_lead: d({ event:"uuid", date:"date", scope:"uuid", user:"uuid" }),
  request_change: d({ event:"uuid", title:"text", details:"text" }),
  respond_change: d({ change:"uuid", rev:"integer", action:"text", note:"text" }, true),
  update_position_request: d({ request:"uuid", date:"date", call:"time", hours:"number", headcount:"integer", assignment_type:"text", room:"text", extra:"text" }),
  submit_hours: d({ offer:"uuid", in:"time", out:"time", break:"integer", note:"text" }, true),
  review_hours: d({ offer:"uuid", approve:"boolean", note:"text" }, true),
  apply_job: d({ job:"uuid", note:"text" }),
  withdraw_job_application: d({ job:"uuid" }),
  save_job: d({ org:"uuid", title:"text", type:"text", location:"text", pay:"text", description:"text", requirements:"text" }, true),
  close_job: d({ job:"uuid" }),
  set_job_applicant: d({ job:"uuid", user:"uuid", status:"text" }, true),
  withdraw_quote_request: d({ req:"uuid" }),
  close_brief: d({ brief:"uuid" }),
  save_quote: d({ event:"uuid", quote:"uuid?", title:"text", lines:"lines", tax:"number", valid:"date?", notes:"text", send:"boolean" }, true),
  approve_quote_rev: d({ quote:"uuid", rev:"integer" }, true),
  request_quote_changes: d({ quote:"uuid", rev:"integer", note:"text" }, true),
  save_invoice: d({ event:"uuid", invoice:"uuid?", kind:"text", lines:"lines", tax:"number", due:"date?", notes:"text", send:"boolean" }, true),
  respond_quote_request: d({ req:"uuid", total:"number", scope:"text", decline:"boolean", reason:"text" }, true),
  save_task: d({ org:"uuid", title:"text", owner:"uuid?", due:"date?", event:"uuid?" }),
  set_task_done: d({ task:"uuid", done:"boolean" }),
  remove_task: d({ task:"uuid" }),
  accept_rental_offer: d({ offer:"uuid" }, true),
  withdraw_rental_offer: d({ offer:"uuid" }),
  cancel_rental_request: d({ req:"uuid" }, true),
  mark_rental_delivered: d({ offer:"uuid" }),
  mark_rental_returned: d({ offer:"uuid" }),
  set_org_rentals: d({ org:"uuid", on:"boolean", note:"text" }),
  save_post: d({ org:"uuid", kind:"text", audience:"text", title:"text", body:"text", event:"uuid?" }),
  pin_post: d({ post:"uuid", pinned:"boolean" }),
  remove_post: d({ post:"uuid" }),
  support_create: d({ kind:"text", subject:"text", body:"text", target_type:"text?", target_id:"uuid?" }),
  support_reply: d({ id:"uuid", body:"text" }),
  support_close: d({ id:"uuid" }),
  save_inventory_item: d({ org:"uuid", item:"uuid?", name:"text", department:"uuid?", quantity:"integer", notes:"text", active:"boolean" }),
  delete_kit: d({ kit:"uuid" }, true),
  set_discoverable: d({ on:"boolean" }),
  set_message_prefs: d({ in_app:"boolean", email:"boolean", reminders:"boolean" }),
  set_ad_personalization: d({ on:"boolean" }),
  set_member_department: d({ org:"uuid", user:"uuid", department:"uuid?" }, true),
  add_team_member: d({ org:"uuid", user:"uuid" }, true),
  remove_team_member: d({ org:"uuid", user:"uuid" }, true),
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function valid(field: Field, v: unknown): boolean {
  if (field.endsWith("?") && v === null) return true;
  const type = field.replace(/\?$/, "");
  if (type === "uuid") return typeof v === "string" && uuid.test(v);
  if (type === "text") return typeof v === "string" && v.length <= 4000 && !v.includes("\u0000");
  if (type === "boolean") return typeof v === "boolean";
  if (type === "integer") return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 1000000;
  if (type === "number") return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100000000;
  if (type === "date") {
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const date = new Date(v + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === v;
  }
  if (type === "lines") {
    if (!Array.isArray(v) || v.length < 1 || v.length > 8) return false;
    return v.every(line => !!line && typeof line === "object" && !Array.isArray(line)
      && Object.keys(line).every(k => ["label","qty","rate"].includes(k))
      && typeof line.label === "string" && line.label.length > 0 && line.label.length <= 200
      && valid("number",line.qty) && valid("number",line.rate));
  }
  if (type === "time") return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v);
  return false;
}
export function parseAction(action: unknown, input: unknown): { action: string; args: Record<string,unknown>; review: boolean } | null {
  if (typeof action !== "string" || !Object.hasOwn(ACTIONS,action) || !input || typeof input !== "object" || Array.isArray(input)) return null;
  const def = ACTIONS[action], obj = input as Record<string,unknown>, args: Record<string,unknown> = {};
  if (Object.keys(obj).some(k => !Object.hasOwn(def.fields,k))) return null;
  for (const [k,field] of Object.entries(def.fields)) {
    const value = obj[k] === undefined && field.endsWith("?") ? null : obj[k];
    if (!valid(field,value)) return null;
    args["p_" + k] = value;
  }
  if (JSON.stringify(args).length > 8000) return null;
  return { action, args, review: def.review };
}
export function actionCatalog() {
  return Object.entries(ACTIONS).map(([name,def]) => ({ name, fields: def.fields, requiresReview: def.review }));
}
