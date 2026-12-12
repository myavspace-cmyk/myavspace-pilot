"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { guardRecord, guardWorkspaceOrg } from "@/lib/workspace-guard";

const back = (tab: string, q: string) => `/warehouse${tab === "kits" ? "?tab=kits&" : "?"}${q}`;
const done = (tab: string, error: unknown, msg: string, keep = "") => {
  revalidatePath("/warehouse");
  redirect(back(tab, error ? `${keep}err=${encodeURIComponent(errMsg(error))}` : `msg=${encodeURIComponent(msg)}`));
};

export async function saveItem(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  const id = String(f.get("id") ?? "") || null;
  const qty = Number(f.get("quantity"));
  const name = String(f.get("name") ?? "").trim();
  const { error } = await sb.rpc("save_inventory_item", {
    p_org: String(f.get("org")), p_item: id, p_name: name, p_department: String(f.get("department") ?? "") || null,
    p_quantity: Number.isFinite(qty) ? Math.floor(qty) : -1, p_notes: String(f.get("notes") ?? ""),
    p_active: id ? f.get("active") === "on" : true,
  });
  done("inventory", error, id ? `${name} saved.` : `${name} added to inventory.`, id ? `edit=${id}&` : "");
}

export async function saveKit(f: FormData) {
  await guardWorkspaceOrg(String(f.get("org") ?? ""));
  const sb = await createClient();
  const id = String(f.get("id") ?? "") || null;
  const rows = Number(f.get("rows") ?? 0);
  const items: { item_id: string; qty: number }[] = [];
  for (let i = 0; i < rows; i++) {
    const item = String(f.get(`item_${i}`) ?? "");
    const qty = Math.floor(Number(f.get(`qty_${i}`) ?? 0));
    if (item && qty > 0) items.push({ item_id: item, qty });
  }
  const name = String(f.get("name") ?? "").trim();
  if (items.length === 0) {
    redirect(back("kits", `kit=${id ?? "new"}&err=${encodeURIComponent("Add at least one item with a quantity.")}`));
  }
  const { error } = await sb.rpc("save_kit", { p_org: String(f.get("org")), p_kit: id, p_name: name, p_notes: String(f.get("notes") ?? ""), p_items: items });
  done("kits", error, id ? `${name} saved.` : `${name} kit created.`, `kit=${id ?? "new"}&`);
}

export async function deleteKit(f: FormData) {
  await guardRecord("kit", String(f.get("id") ?? ""));
  const sb = await createClient();
  if (f.get("confirm") !== "on") redirect(back("kits", `err=${encodeURIComponent("Tick the box to confirm deleting the kit.")}`));
  const { error } = await sb.rpc("delete_kit", { p_kit: String(f.get("id")) });
  done("kits", error, `${String(f.get("name") ?? "Kit")} deleted. Shows that already used it keep their gear.`);
}
