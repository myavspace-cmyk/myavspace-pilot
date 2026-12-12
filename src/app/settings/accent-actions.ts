"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { guardWorkspaceOrg } from "@/lib/workspace-guard";
import { accentPasses, normHex } from "@/lib/contrast";

// Custom colors (flag "brand_overrides", ships off). The database re-checks the flag, the role and the contrast rule.
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const UNREADABLE = "That color can't be made readable in both light and dark mode. Try a darker or more saturated color.";
function back(q: Record<string, string>): never { revalidatePath("/", "layout"); redirect(`/settings?${new URLSearchParams(q)}#colors`); }
const fail = (m: string) => back({ err: /Only a company admin/.test(m) ? "Only a company admin can change its color." : /off/i.test(m) ? "Custom colors are switched off." : /readable/.test(m) ? UNREADABLE : "Couldn't save the color. Try again." });

/** Your own choice: MyAVSpace purple, your company's color, or your own color. Applies only to you. */
export async function saveMyAccent(f: FormData) {
  const source = v(f, "source"); const raw = v(f, "color");
  if (!["brand", "company", "personal"].includes(source)) back({ err: "Choose one option." });
  const color = raw ? normHex(raw) : null;
  if (raw && (!color || !accentPasses(color))) back({ err: UNREADABLE });
  const sb = await createClient();
  const { error } = await sb.rpc("set_my_accent", { p_source: source, p_color: color });
  if (error) fail(error.message);
  back({ msg: "Color saved." });
}

/** Company color (admins of the active company). Clearing it returns everyone to MyAVSpace purple. */
export async function saveOrgAccent(f: FormData) {
  const org = v(f, "org"); await guardWorkspaceOrg(org);
  const raw = f.get("clear") === "1" ? "" : v(f, "color");
  const color = raw ? normHex(raw) : null;
  if (raw && (!color || !accentPasses(color))) back({ err: UNREADABLE });
  const sb = await createClient();
  const { error } = await sb.rpc("set_org_accent", { p_org: org, p_color: color });
  if (error) fail(error.message);
  back({ msg: color ? "Company color saved." : "Company color cleared." });
}
