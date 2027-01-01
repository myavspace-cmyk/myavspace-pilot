"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { SIGN_IN_HANDOFF_COOKIE, SIGN_IN_HANDOFF_OPTIONS } from "@/lib/auto-logout";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { clientInfo, myAdmin, routeFor, safeNext } from "@/lib/admin";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const GENERIC = "Email or password is wrong, or this account isn't a MAVS administrator.";
const when = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) + " ET";

type SB = Awaited<ReturnType<typeof createClient>>;
// Move a signed-in admin to the next step the database asks for; starts the admin session when nothing else is needed.
async function goOn(sb: SB, next: string): Promise<never> {
  const me = await myAdmin();
  if (!me) redirect("/");
  let state = me.state;
  if (state === "login" || state === "locked") state = String((await sb.rpc("admin_session_start")).data ?? "login");
  if (state === "login") redirect(`/mavs-admin/login?next=${encodeURIComponent(next)}&err=${encodeURIComponent("Sign in again to continue.")}`);
  redirect(routeFor(state, next));
}

export async function adminSignIn(f: FormData) {
  const email = v(f, "email").toLowerCase(); const password = String(f.get("password") ?? "");
  const next = safeNext(v(f, "next")); const invite = v(f, "invite");
  const { ip, ua } = await clientInfo();
  const back = (err: string): never => redirect(`/mavs-admin/login?${new URLSearchParams({ err, email, next, ...(invite ? { invite } : {}) })}`);
  const sb = await createClient();
  const { data: lockedUntil } = await sb.rpc("admin_login_locked_until", { p_email: email, p_ip: ip });
  if (lockedUntil) return back(`Too many attempts. Sign-in from here is paused until ${when(String(lockedUntil))}.`);
  // A fresh session for the admin area, separate from any ordinary sign-in in this browser.
  await sb.auth.signOut({ scope: "local" });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    const { data: lu } = await sb.rpc("admin_login_failed", { p_email: email, p_ip: ip, p_user_agent: ua, p_reason: /confirm/i.test(error.message) ? "email not confirmed" : "wrong password" });
    return back(lu ? `Too many attempts. Sign-in from here is paused until ${when(String(lu))}.` : /confirm/i.test(error.message) ? "Confirm your email address first, then sign in." : GENERIC);
  }
  if (invite) {
    const { error: ce } = await sb.rpc("admin_claim_invite", { p_token: invite });
    if (ce) { await sb.auth.signOut({ scope: "local" }); return back(errMsg(ce)); }
  }
  const me = await myAdmin();
  if (!me) {
    await sb.auth.signOut({ scope: "local" });
    await sb.rpc("admin_login_failed", { p_email: email, p_ip: ip, p_user_agent: ua, p_reason: "not an administrator" });
    return back(GENERIC);
  }
  if (me.state === "unverified") { await sb.auth.signOut({ scope: "local" }); return back("Confirm your email address before signing in as an admin."); }
  (await cookies()).set(SIGN_IN_HANDOFF_COOKIE, "1", SIGN_IN_HANDOFF_OPTIONS);
  await goOn(sb, next);
}

// After the browser verified an authenticator code (sign-in, unlock or confirm-it's-you).
export async function finishAdminStep(next: string) {
  const sb = await createClient();
  await goOn(sb, safeNext(next));
}

// Admins without an authenticator confirm it's them with their password (a new session replaces the current one).
export async function confirmWithPassword(f: FormData) {
  const next = safeNext(v(f, "next")); const mode = v(f, "mode") || "reauth";
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user?.email) redirect(`/mavs-admin/login?next=${encodeURIComponent(next)}`);
  const email = user.email.toLowerCase();
  const { ip, ua } = await clientInfo();
  const back = (err: string): never => redirect(`/mavs-admin/verify?${new URLSearchParams({ mode, next, err })}`);
  const { data: lockedUntil } = await sb.rpc("admin_login_locked_until", { p_email: email, p_ip: ip });
  if (lockedUntil) return back(`Too many attempts. Try again after ${when(String(lockedUntil))}.`);
  await sb.auth.signOut({ scope: "local" });
  const { error } = await sb.auth.signInWithPassword({ email, password: String(f.get("password") ?? "") });
  if (error) {
    await sb.rpc("admin_login_failed", { p_email: email, p_ip: ip, p_user_agent: ua, p_reason: "wrong password (confirm)" });
    redirect(`/mavs-admin/login?${new URLSearchParams({ next, email, err: "That password didn't match. Sign in again." })}`);
  }
  await goOn(sb, next);
}

export async function claimInvite(f: FormData) {
  const token = v(f, "token");
  const sb = await createClient();
  const { error } = await sb.rpc("admin_claim_invite", { p_token: token });
  if (error) redirect(`/mavs-admin/accept?${new URLSearchParams({ token, err: errMsg(error) })}`);
  // Start the admin area with a fresh sign-in.
  await sb.auth.signOut({ scope: "local" });
  redirect(`/mavs-admin/login?${new URLSearchParams({ msg: "You're now a MAVS administrator. Sign in to the admin area to finish setting up." })}`);
}

export async function registerForInvite(f: FormData) {
  const token = v(f, "token"); const password = String(f.get("password") ?? ""); const confirm = String(f.get("confirm") ?? "");
  const back = (err: string): never => redirect(`/mavs-admin/accept?${new URLSearchParams({ token, err })}`);
  const sb = await createClient();
  const { data: info } = await sb.rpc("admin_invite_info", { p_token: token });
  const inv = ((info as { email: string | null; state: string }[] | null) ?? [])[0];
  if (!inv || inv.state !== "open") return back("This invite link is no longer valid.");
  const email = (inv.email ?? v(f, "email")).toLowerCase();
  if (password.length < 12) return back("Use a password of at least 12 characters.");
  if (password !== confirm) return back("The two passwords don't match.");
  if (!inv.email) {
    const { error } = await sb.rpc("admin_invite_register", { p_token: token, p_email: email });
    if (error) return back(errMsg(error));
  }
  const { origin } = await clientInfo();
  await sb.auth.signOut({ scope: "local" });
  const { data, error } = await sb.auth.signUp({
    email, password,
    options: { emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(`/mavs-admin/accept?token=${token}`)}` },
  });
  if (error) return back(/registered|exists/i.test(error.message) ? "That email already has a sign-in. Use \"I already have a sign-in\" below." : errMsg(error));
  if (data.session) {
    const { error: ce } = await sb.rpc("admin_claim_invite", { p_token: token });
    if (ce) return back(errMsg(ce));
    await sb.auth.signOut({ scope: "local" });
    redirect(`/mavs-admin/login?${new URLSearchParams({ email, msg: "You're now a MAVS administrator. Sign in to finish setting up." })}`);
  }
  redirect(`/mavs-admin/accept?${new URLSearchParams({ token, sent: email })}`);
}
