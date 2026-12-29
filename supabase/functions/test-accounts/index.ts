// Test accounts for admins (supabase/migrations/20261230020000_test_accounts.sql). Runs inside Supabase, where the
// service key lives; the website never holds it. Deploy with verify_jwt on: only signed-in callers reach this code.
//
// POST { action: "setup" }              Super Admin (fresh sign-in): creates the sample accounts that don't exist yet.
// POST { action: "switch", key: "..." } Super Admin or Support admin (fresh sign-in): returns a one-time sign-in token
//                                       for that sample account. Never works for a real account.
// Every call is checked and audited by test_account_authorize, run with the caller's own session first.
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const clean = (m: string) => m.replace(/^.*?ERROR:\s*/, "").slice(0, 300);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Sign in first" }, 401);
  const body = (await req.json().catch(() => null)) as { action?: string; key?: string } | null;
  const action = body?.action === "setup" || body?.action === "switch" ? body.action : null;
  if (!action) return json({ error: "Unknown action" }, 400);

  // 1. Authorize with the caller's own session (admin role, permission, fresh sign-in, audit).
  const asCaller = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: ok, error: denied } = await asCaller.rpc("test_account_authorize", { p_action: action, p_key: body?.key ?? null });
  if (denied) return json({ error: clean(denied.message) }, /REAUTH_REQUIRED/.test(denied.message) ? 428 : 403);

  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  if (action === "switch") {
    // 2. A one-time magic-link token for the sample address only (test_account_authorize returns only catalog emails).
    const email = String((ok as { email: string }).email);
    if (!/^mavs-test-[a-z]+@example\.com$/.test(email)) return json({ error: "Not a test account" }, 403);
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (error || !data?.properties?.hashed_token) return json({ error: "Couldn't start the test sign-in" }, 500);
    return json({ token_hash: data.properties.hashed_token });
  }

  // Setup: create each missing sample account (no password, email marked confirmed, never emailed), then finish it.
  const { by, missing } = ok as { by: string; missing: { key: string; email: string }[] };
  const made: string[] = [];
  for (const m of missing) {
    if (!/^mavs-test-[a-z]+@example\.com$/.test(m.email)) continue;
    let userId: string | null = null;
    const { data: created, error } = await admin.auth.admin.createUser({ email: m.email, email_confirm: true });
    if (created?.user) userId = created.user.id;
    else if (error && /already/i.test(error.message)) {
      const { data: found } = await admin.from("profiles").select("id").eq("email", m.email).maybeSingle();
      userId = (found as { id: string } | null)?.id ?? null;
    }
    if (!userId) return json({ error: `Couldn't create the ${m.key} test account`, made }, 500);
    const { error: finErr } = await admin.rpc("test_account_finish", { p_key: m.key, p_user: userId, p_by: by });
    if (finErr) return json({ error: clean(finErr.message), made }, 500);
    made.push(m.key);
  }
  return json({ made });
});
