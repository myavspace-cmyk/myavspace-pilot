"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";
import { decodeDesign, isDesignBody, safeLink } from "@/lib/marketing-design";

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
  if (body.length > 19000 || !decodeDesign(body)) return "The email design is invalid or too long.";
  if (v(f, "category") !== "marketing" || f.getAll("channels").map(String).join(",") !== "email")
    return "Designed newsletters must use the Marketing category and email channel only.";
  if (!safeLink(v(f, "link_url")) || !v(f, "link_label")) return "Enter a valid main button link and label.";
  return null;
}
// A designed message can be delivered only after the compatible worker is deployed.
async function ensureDesignReady(sb: Awaited<ReturnType<typeof createClient>>, id: string) {
  if (process.env.MARKETING_DESIGN_READY === "true") return;
  const { data, error } = await sb.rpc("admin_comm_get", { p_id: id });
  if (error || !data) done("/admin/comms", error || new Error("Message not found"), "");
  if (isDesignBody(String((data as { body?: string }).body ?? "")))
    redirect("/admin/comms/" + encodeURIComponent(id) + "?" + new URLSearchParams({ err: "The marketing email worker must be deployed and enabled before testing or sending this design." }));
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
  await ensureDesignReady(sb, id);
  const { data, error } = await sb.rpc("admin_comm_submit", { p_id: id, p_confirm: Number(v(f, "confirm")) || -1 });
  done(`/admin/comms/${id}`, error, data === "pending_approval" ? "Sent for approval. A different MAVS Admin has to approve it before it goes out."
    : data === "scheduled" ? "Scheduled. It goes out within 15 minutes of the send time." : "Sent.");
}
export async function reviewMessage(f: FormData) {
  const sb = await createClient(); const id = v(f, "id"); const ok = v(f, "approve") === "1";
  if (ok) await ensureDesignReady(sb, id);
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
