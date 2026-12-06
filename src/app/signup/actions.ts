"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// Public: anyone signed out can ask for access. Nothing is created until someone approves it.
export async function submitSignup(f: FormData) {
  const kind = v(f, "kind");
  // a hidden field real people never fill in; bots often do
  if (v(f, "website")) redirect("/signup?sent=1");
  const keep = new URLSearchParams({ kind, name: v(f, "name"), email: v(f, "email"), phone: v(f, "phone"), city: v(f, "city"), company: v(f, "company"), ckind: v(f, "ckind"), q: v(f, "q"), org: v(f, "org"), note: v(f, "note") });
  const sb = await createClient();
  const { error } = await sb.rpc("submit_signup", {
    p_kind: kind, p_email: v(f, "email"), p_name: v(f, "name"), p_phone: v(f, "phone"), p_city: v(f, "city"),
    p_company: v(f, "company"), p_company_kind: v(f, "ckind"), p_org: /^[0-9a-f-]{36}$/i.test(v(f, "org")) ? v(f, "org") : null, p_note: v(f, "note"),
  });
  if (error) { keep.set("err", errMsg(error)); redirect(`/signup?${keep}`); }
  redirect(`/signup?sent=1&kind=${encodeURIComponent(kind)}`);
}
