"use server";
import { guardRecord } from "@/lib/workspace-guard";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

export async function wrapGear(f: FormData) {
  await guardRecord("event", String(f.get("event") ?? ""));
  const sb = await createClient();
  const ev = String(f.get("event") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(ev)) redirect("/warehouse");
  const lines: { line: string; status: string; note: string }[] = [];
  for (const [k, val] of f.entries()) {
    if (!k.startsWith("s_")) continue;
    const id = k.slice(2), st = String(val);
    if (st !== "returned" && st !== "damaged") continue;
    lines.push({ line: id, status: st, note: String(f.get(`n_${id}`) ?? "").trim() });
  }
  if (lines.length === 0) redirect(`/events/${ev}/wrap?err=${encodeURIComponent("Nothing was set to come back.")}`);
  const { data, error } = await sb.rpc("wrap_gear", { p_event: ev, p_lines: lines });
  revalidatePath(`/events/${ev}/wrap`); revalidatePath(`/events/${ev}/gear`); revalidatePath(`/events/${ev}/day`); revalidatePath("/warehouse");
  if (error) redirect(`/events/${ev}/wrap?err=${encodeURIComponent(errMsg(error))}`);
  const dmg = lines.filter((l) => l.status === "damaged").length;
  redirect(`/events/${ev}/wrap?msg=${encodeURIComponent(`Checked in ${data ?? lines.length} line${(data ?? lines.length) === 1 ? "" : "s"}${dmg ? `, ${dmg} marked damaged` : ""}.`)}`);
}
