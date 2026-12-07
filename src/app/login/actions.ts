"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

const back = (q: Record<string, string>) => redirect(`/login?${new URLSearchParams(q)}`);

export async function signInWithPassword(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) back({ err: "Email or password is wrong.", email });
  redirect("/");
}

export async function sendSignInLink(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!email.includes("@")) back({ err: "Enter your email.", email });
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const supabase = await createClient();
  // Accounts are only created for emails that joined or were invited: a database rule rejects everyone else.
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, emailRedirectTo: `${origin}/auth/callback` },
  });
  if (error) {
    const invite = /database error|invite/i.test(error.message);
    back({ err: invite ? "There's no account for that email yet. Join from the sign-in page first." : error.message, email });
  }
  back({ sent: "1", email });
}
