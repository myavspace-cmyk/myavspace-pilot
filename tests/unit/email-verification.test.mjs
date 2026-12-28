// Email verification: basic use before the emailed code; company access, gigs, offers, pay, the directory and admin
// invites only after one person proves both the inbox and the password. Static checks of the migration and the app wiring,
// plus the server-side flow against a fake Supabase client. The database behaviour itself is covered by the isolated check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { completeEmailVerification, isEmailVerified } from "../../src/lib/email-verification.ts";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const MIG = "supabase/migrations/20261228010000_email_verification.sql";
const sql = read(MIG), code = sql.replace(/--[^\n]*/g, "");

test("runs after the company signup approval migration, and backfills before anything else changes", () => {
  const files = readdirSync(new URL("../../supabase/migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).sort();
  assert.ok(files.indexOf("20261227210000_company_signup_approval.sql") < files.indexOf("20261228010000_email_verification.sql"));
  assert.equal(files.at(-1), "20261228010000_email_verification.sql");
  const backfill = code.indexOf("insert into public.email_verifications (user_id, email, verified_at, method)\nselect u.id, lower(u.email), u.email_confirmed_at, 'confirmed_before_change'");
  assert.ok(backfill > 0 && backfill < code.indexOf("create or replace function public.accept_pilot_invite()"));
  assert.match(sql, /ORDER: apply this BEFORE turning email confirmation off/);
});

test("verification records and tokens are private: no table access, internal functions not callable", () => {
  for (const t of ["email_verifications", "email_verification_tokens"]) {
    assert.match(code, new RegExp(`alter table public\\.${t} enable row level security;\\nrevoke all on public\\.${t} from public, anon, authenticated;`));
    assert.doesNotMatch(code, new RegExp(`grant [a-z, ]+ on public\\.${t}`));
  }
  assert.match(code, /revoke all on function public\.user_email_verified\(uuid\), public\.require_verified_email\(\), public\.grant_verified_access\(uuid\),\s*public\.session_method_since\(text\[\], timestamptz\), public\.finish_verification\(uuid, text\) from public, anon, authenticated;/);
  assert.match(code, /grant execute on function public\.my_email_verified\(\), public\.signup_request_ready\(uuid\), public\.begin_email_verification\(\),\s*public\.finish_email_verification\(text\) to authenticated;/);
  assert.match(code, /token_hash text primary key/);                       // only the hash of a token is stored
});

test("verified means the account's CURRENT email (an email change needs verifying again)", () => {
  assert.match(code, /where v\.user_id = p_user and v\.email = lower\(u\.email\)/);
});

test("two proofs: inbox (code or link, 15 min) then password session after the token, with the token", () => {
  assert.match(code, /session_method_since\(array\['otp', 'magiclink', 'recovery', 'invite', 'email\/signup'\], now\(\) - interval '15 minutes'\)/);
  assert.match(code, /if not public\.session_method_since\(array\['password'\], t\.created_at\) then/);
  assert.match(code, /t\.user_id <> uid or t\.used_at is not null or t\.expires_at < now\(\)/);
  assert.match(code, /interval '1 hour'\) >= 10 then/);                    // attempt limit
  // Accounts with no password can't have one known to someone else: the inbox proof alone is enough.
  assert.match(code, /if not has_pw then\s*perform public\.finish_verification\(uid, 'link_no_password'\);/);
  // Success signs out every other session of the account.
  assert.match(code, /delete from auth\.sessions where user_id = p_user and id is distinct from public\.jwt_session\(\);/);
});

test("signup trigger gives no access at creation; access is applied only by verification", () => {
  const trig = code.slice(code.indexOf("create or replace function public.accept_pilot_invite()"), code.indexOf("create or replace function public.decide_signup"));
  assert.doesNotMatch(trig, /insert into public\.(memberships|labor_roster)/);
  assert.doesNotMatch(trig, /insert into public\.notifications/);       // admins hear about it only after verification
  assert.match(trig, /perform public\.grant_verified_access\(new\.id\);/);
  const grant = code.slice(code.indexOf("create or replace function public.grant_verified_access"), code.indexOf("create or replace function public.session_method_since"));
  assert.match(grant, /if not public\.user_email_verified\(p_user\) then return; end if;/);
  assert.match(grant, /s\.status = 'approved' and s\.decided_by is not null/);
});

test("company admins never see or decide requests from unverified people", () => {
  assert.match(code, /create policy signup_requests_select on public\.signup_requests for select to authenticated\s*using \(\(kind in \('company','freelancer'\) and public\.is_pilot_admin\(\)\) or \(kind = 'join' and public\.is_org_admin\(org_id\) and public\.signup_request_ready\(id\)\)\);/);
  assert.match(code, /if v_user is null or not public\.user_email_verified\(v_user\) then raise exception 'Request not found'; end if;/);
  assert.match(code, /pg_temp\.patch\('public\.action_items\(\)'.*\n.*public\.signup_request_ready\(s\.id\)/);
  assert.match(code, /pg_temp\.patch\('public\.submit_signup\(text,text,text,text,text,text,text,uuid,text\)'/);
  // signup_request_ready answers only for that company's admins (no probing other emails).
  assert.match(code, /where s\.id = p_id and public\.is_org_admin\(s\.org_id\) and public\.user_email_verified\(u\.id\)/);
});

test("every gated function gets its check", () => {
  for (const f of ["apply_gig(uuid,text)", "apply_job(uuid,text)", "respond_offer(uuid,boolean)", "request_evaluation(uuid,uuid,text)",
    "redeem_promo(text)", "choose_sandbox_plan(text)", "register_class(uuid,boolean)"]) assert.ok(code.includes(`'public.${f}'`), f);
  for (const [f, who] of [["send_offer(uuid,uuid,numeric)", "p_freelancer"], ["add_team_member(uuid,uuid)", "p_user"], ["add_to_roster(uuid,uuid)", "p_user"], ["select_applicant(uuid,uuid)", "p_user"]])
    assert.match(code, new RegExp(`pg_temp\\.guard\\('public\\.${f.replace(/[()]/g, "\\$&")}', 'if not public\\.user_email_verified\\(${who}\\)`), f);
  assert.match(code, /pg_temp\.patch\('public\.open_gigs\(\)', 'where auth\.uid\(\) is not null', 'where auth\.uid\(\) is not null and public\.user_email_verified\(auth\.uid\(\)\)'\)/);
  assert.match(code, /pg_temp\.patch\('public\.sees_discoverable\(uuid\)', 'p\.discoverable and', 'p\.discoverable and public\.user_email_verified\(p\.id\) and'\)/);
  assert.match(code, /if coalesce\(p_on, false\) then perform public\.require_verified_email\(\); end if;/);
  // Platform admin: verified replaces "email confirmed" (meaningless once confirmation is off).
  assert.match(code, /pg_temp\.patch\('public\.admin_session_state\(\)'/);
  assert.match(code, /pg_temp\.patch\('public\.admin_claim_invite\(text\)'/);
  // In-place changes refuse to apply unless the reviewed text is found exactly once.
  assert.match(code, /if n <> 1 then raise exception/);
});

// ---- app wiring ----
test("signup signs in for basic use, emails a code and goes to /verify-email", () => {
  const a = read("src/app/signup/actions.ts");
  assert.match(a, /if \(data\.session\) \{[\s\S]*?signInWithOtp\(\{ email: v\(f, "email"\)\.toLowerCase\(\), options: \{ shouldCreateUser: false[\s\S]*?redirect\("\/verify-email\?sent=1"\);/);
});

test("verify page: code + password, never creates accounts, warns not to share the code", () => {
  const a = read("src/app/verify-email/actions.ts"), p = read("src/app/verify-email/page.tsx");
  assert.match(a, /verifyOtp\(\{ email, token: code, type: "email" \}\)/);
  assert.match(a, /completeEmailVerification\(sb, email, password\)/);
  assert.match(a, /shouldCreateUser: false/);
  assert.match(p, /Never share this code/);
  assert.match(p, /name="password" type="password"/);
  assert.match(p, /Reset the password<\/Link> from your inbox/);
});

test("links and password reset finish verification; the shell shows a banner while unverified", () => {
  const cb = read("src/app/auth/callback/route.ts"), la = read("src/app/login/actions.ts"), sh = read("src/app/Shell.tsx");
  assert.match(cb, /if \(!r\.ok && r\.needsPassword\) return NextResponse\.redirect\(`\$\{origin\}\/reset-password\?verify=1`\);/);
  assert.match(la, /if \(user!\.email && !\(await isEmailVerified\(supabase\)\)\) \{\s*const r = await completeEmailVerification\(supabase, user!\.email, pw\);/);
  assert.match(sh, /data-testid="verify-email-banner"/);
  assert.match(sh, /const unverified = user \? !\(await isEmailVerified\(sb\)\) : false;/);
  assert.ok(read("src/lib/intro.ts").includes('"/verify-email"'));
});

// ---- the server-side steps, against a fake client ----
function fake({ begin, finish = { data: { status: "verified" } }, signIn = { error: null }, verified }) {
  const calls = [];
  return { calls, auth: { signInWithPassword: async (x) => { calls.push(["signIn", x.email]); return signIn; } },
    rpc: async (fn, args) => { calls.push([fn, args]);
      if (fn === "begin_email_verification") return begin;
      if (fn === "finish_email_verification") return finish;
      if (fn === "my_email_verified") return verified; } };
}

test("flow: account without a password is verified by the link alone", async () => {
  const sb = fake({ begin: { data: { status: "verified" } } });
  assert.deepEqual(await completeEmailVerification(sb, "a@example.test"), { ok: true });
  assert.deepEqual(sb.calls.map((c) => c[0]), ["begin_email_verification"]);
});

test("flow: password account signs in with the password, then finishes with the token", async () => {
  const sb = fake({ begin: { data: { status: "needs_password", token: "t0k" } } });
  assert.deepEqual(await completeEmailVerification(sb, "a@example.test", "pw-123456"), { ok: true });
  assert.deepEqual(sb.calls, [["begin_email_verification", undefined], ["signIn", "a@example.test"], ["finish_email_verification", { p_token: "t0k" }]]);
});

test("flow: no password given -> asks for it (link callback sends them to choose one)", async () => {
  const r = await completeEmailVerification(fake({ begin: { data: { status: "needs_password", token: "t" } } }), "a@example.test");
  assert.equal(r.ok, false); assert.equal(r.needsPassword, true);
});

test("flow: wrong password stops before finishing and points to password reset", async () => {
  const sb = fake({ begin: { data: { status: "needs_password", token: "t" } }, signIn: { error: { message: "Invalid login credentials" } } });
  const r = await completeEmailVerification(sb, "a@example.test", "nope");
  assert.equal(r.ok, false); assert.match(r.error, /Forgot password/);
  assert.ok(!sb.calls.some((c) => c[0] === "finish_email_verification"));
});

test("flow: database refusal is passed through", async () => {
  const r = await completeEmailVerification(fake({ begin: { error: { message: "Enter the code from your email first." } } }), "a@example.test", "x");
  assert.deepEqual(r, { ok: false, error: "Enter the code from your email first." });
});

test("before the migration is applied nothing changes: an unknown function counts as verified", async () => {
  assert.equal(await isEmailVerified(fake({ verified: { error: { message: "function not found" } } })), true);
  assert.equal(await isEmailVerified(fake({ verified: { data: false } })), false);
  assert.equal(await isEmailVerified(fake({ verified: { data: true } })), true);
});
