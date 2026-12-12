"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { WS_COOKIE, workspaceChoices } from "@/lib/workspace";

// The only writers of the workspace cookie (never written during render). The value is re-validated here and again on
// every request; it grants nothing.
export async function setWorkspace(f: FormData) {
  const s = await requireUser();
  const { data: on, error } = await s.supabase.rpc("feature_on", { p_key: "workspaces" });
  if (error || on !== true) redirect("/");
  const v = String(f.get("ws") ?? "");
  const ok = workspaceChoices(s.allMemberships, s.isFreelancer).some((c) => c.value === v);
  const jar = await cookies();
  if (ok) jar.set(WS_COOKIE, `${s.user.id}:${v}`, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  else jar.delete(WS_COOKIE);
  revalidatePath("/", "layout");
  redirect("/");
}

export async function clearWorkspace() {
  (await cookies()).delete(WS_COOKIE);
  revalidatePath("/", "layout");
  redirect("/");
}
