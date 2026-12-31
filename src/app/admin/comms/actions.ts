"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";
import { contrastIssues, copyName, decodeDesign, isDesignBody, safeLink } from "@/lib/marketing-design";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const lines = (s: string) => s.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
function done(here: string, err: unknown, msg: string): never {
  revalidatePath("/admin/comms"); revalidatePath(here);
  if (err) adminRedirectFor(err, here);
  redirect(`${here}?${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}`);
}
function designError(f: FormData): string | null {
  const body = String(f.get("body") ?? "");
  if (!isDesignBody(body)) return null;
  const design = body.length > 19000 ? null : decodeDesign(body);
  if (!design) return "The email design is invalid or too long.";
  const unreadable = contrastIssues(design);
  if (unreadable.length) return unreadable[0];
  if (v(f, "category") !== "marketing" || f.getAll("channels").map(String).join(",") !== "email")
    return "Designed newsletters must use the Marketing category and email channel only.";
  if (!safeLink(v(f, "link_url")) || !v(f, "link_label")) return "Enter a valid main button link and label.";
  return null;
}
// Before testing or sending: a designed message needs the compatible worker (MARKETING_DESIGN_READY), and any
// marketing email needs the platform's postal address (CAN-SPAM). Tests to yourself are allowed without the address.
async function ensureDesignReady(sb: Awaited<ReturnType<typeof createClient>>, id: string, sending = false) {
  const { data, error } = await sb.rpc("admin_comm_get", { p_id: id });
  if (error || !data) done("/admin/comms", error || new Error("Message not found"), "");
  const m = data as { body?: string; category?: string; channels?: string[] };
  const stop = (err: string): never => redirect("/admin/comms/" + encodeURIComponent(id) + "?" + new URLSearchParams({ err }));
  if (process.env.MARKETING_DESIGN_READY !== "true" && isDesignBody(String(m.body ?? "")))
    stop("The marketing email worker must be deployed and enabled before testing or sending this design.");
  if (sending && m.category === "marketing" && (m.channels ?? []).includes("email")) {
    const { data: p } = await sb.rpc("platform_public");
    if (!String((p as { mailing_address?: string | null } | null)?.mailing_address ?? "").trim())
      stop("Marketing emails must include a postal address. Add the mailing address in Admin → Settings first.");
  }
}
const fields = (f: FormData) => {
  const emails = lines(v(f, "emails"));
  return {
    name: v(f, "name"), category: v(f, "category"), subject: v(f, "subject"), body: String(f.get("body") ?? ""),
    link_url: v(f, "link_url"), link_label: v(f, "link_label"), channels: f.getAll("channels").map(String), template_id: v(f, "template_id"),
    scheduled_at: v(f, "scheduled_at") ? new Date(v(f, "scheduled_at")).toISOString() : "",
    audience: emails.length ? { emails } : { categories: f.getAll("cats").map(String), plans: f.getAll("plans").map(String), markets: lines(v(f, "markets")) },
  };
};
export async function saveMessage(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  const invalid = designError(f);
  if (invalid) redirect((id ? "/admin/comms/" + encodeURIComponent(id) : "/admin/comms/new") + "?" + new URLSearchParams({ err: invalid }));
  const { data, error } = await sb.rpc("admin_comm_save", { p_id: id || null, p: fields(f) });
  if (error) done(id ? `/admin/comms/${id}` : "/admin/comms/new", error, "");
  done(`/admin/comms/${data}`, null, "Draft saved. Check the counts and preview, then send yourself a test.");
}
export async function testMessage(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  await ensureDesignReady(sb, id);
  done(`/admin/comms/${id}`, (await sb.rpc("admin_comm_test", { p_id: id })).error, "Test sent to you. Check your bell or Messages.");
}
export async function submitMessage(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  await ensureDesignReady(sb, id, true);
  const { data, error } = await sb.rpc("admin_comm_submit", { p_id: id, p_confirm: Number(v(f, "confirm")) || -1 });
  done(`/admin/comms/${id}`, error, data === "pending_approval" ? "Sent for approval. A different MAVS Admin has to approve it before it goes out."
    : data === "scheduled" ? "Scheduled. It goes out within 15 minutes of the send time." : "Sent.");
}
export async function reviewMessage(f: FormData) {
  const sb = await createClient(); const id = v(f, "id"); const ok = v(f, "approve") === "1";
  if (ok) await ensureDesignReady(sb, id, true);
  const { data, error } = await sb.rpc("admin_comm_review", { p_id: id, p_approve: ok, p_note: v(f, "note") });
  done(`/admin/comms/${id}`, error, !ok ? "Sent back to draft." : data === "scheduled" ? "Approved. It goes out at the scheduled time." : "Approved and sent.");
}
export async function cancelMessage(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  done(`/admin/comms/${id}`, (await sb.rpc("admin_comm_cancel", { p_id: id })).error, "Canceled. Nothing was sent.");
}
export async function copyMessage(f: FormData) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_comm_copy", { p_id: v(f, "id") });
  if (error) done(`/admin/comms/${v(f, "id")}`, error, "");
  done(`/admin/comms/${data}`, null, "Copy made as a new draft.");
}
export async function saveTemplate(f: FormData) {
  const invalid = designError(f);
  if (invalid) redirect("/admin/comms?" + new URLSearchParams({ err: invalid }));
  const sb = await createClient();
  done("/admin/comms", (await sb.rpc("admin_comm_template_save", { p_id: v(f, "id") || null, p: {
    name: v(f, "name"), category: v(f, "category"), subject: v(f, "subject"), body: String(f.get("body") ?? ""), link_url: v(f, "link_url"),
    link_label: v(f, "link_label"), channels: f.getAll("channels").map(String), archived: f.get("archived") === "1",
  } })).error, "Template saved.");
}

// Duplicate a template (plain or designed) as a new, active template, through the same save the editor uses
// (admin_comm_template_save: Communications permission, same checks). Category and channels are copied unchanged, so a
// marketing template stays marketing and keeps its consent and unsubscribe handling.
export async function duplicateTemplate(f: FormData) {
  const sb = await createClient(); const id = v(f, "id");
  const { data, error } = await sb.rpc("admin_comms");
  if (error) done("/admin/comms", error, "");
  type T = { id: string; name: string; category: string; subject: string; body: string | null; link_url: string | null; link_label: string | null; channels?: string[] };
  const t = (((data ?? {}) as { templates?: T[] }).templates ?? []).find((x) => x.id === id);
  if (!t) done("/admin/comms", new Error("Template not found"), "");
  const { data: newId, error: saveErr } = await sb.rpc("admin_comm_template_save", { p_id: null, p: {
    name: copyName(t!.name), category: t!.category, subject: t!.subject, body: t!.body ?? "", link_url: t!.link_url ?? "", link_label: t!.link_label ?? "",
    channels: t!.channels?.length ? t!.channels : isDesignBody(t!.body ?? "") ? ["email"] : ["in_app"], archived: false } });
  if (saveErr) done("/admin/comms", saveErr, "");
  revalidatePath("/admin/comms");
  redirect(isDesignBody(t!.body ?? "") ? `/admin/comms/design?template=${newId}&msg=${encodeURIComponent("Template duplicated. You're editing the copy.")}`
    : `/admin/comms?msg=${encodeURIComponent("Template duplicated.")}`);
}
