"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export async function setTheme(f: FormData) {
  const t = String(f.get("theme") ?? "system");
  const jar = await cookies();
  jar.set("theme", ["light", "dark", "system"].includes(t) ? t : "system", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  redirect("/settings?msg=Theme+saved.");
}
