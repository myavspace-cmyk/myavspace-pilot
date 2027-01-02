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
  // Later migrations (push notifications, job costing, test accounts) may sort after it; it only has to follow signup approval.
  const backfill = code.indexOf("insert into public.email_verifications (user_id, email, verified_at, method)\nselect u.id, lower(u.email), u.email_confirmed_at, 'confirmed_before_change'");
  assert.ok(backfill > 0 && backfill < code.indexOf("create or replace function public.accept_pilot_invite()"));
  assert.match(sql, /ORDER: apply this BEFORE turning email confirmation off/);
});

test("verification records and tokens are private: no table access, internal functions not callable", () => {
  for (const t of ["email_verifications", "email_verification_tokens"]) {
    assert.match(code, new RegExp(`alter table public\\.${t} enable row level security;\\nrevoke all on public\\.${t} from public, anon, authenticated;`));
    assert.doesNotMatch(code, new RegExp(`grant [a-z, ]+ on public\\.${t}`));
  }
  assert.match(code, /revoke all on function public\.user_email_verified\(uuid\), public\.require_verified_email\(\), public\.grant_verified_access\(uuid\),\s*public\.session_method_since\(text\[\], timestamptz\), public\.finish_verification\(uuid, text\), public\.require_active_session\(\),\s*public\.email_verification_email_changed\(\) from public, anon, authenticated;/);
  assert.match(code, /grant execute on function public\.my_email_verified\(\), public\.signup_request_ready\(uuid\), public\.begin_email_verification\(\),\s*public\.finish_email_verification\(text\) to authenticated;/);
  assert.match(code, /token_hash text primary key/);                       // only the hash of a token is stored
});

test("verified means the account's CURRENT email (an email change needs verifying again)", () => {
  assert.match(code, /where v\.user_id = p_user and v\.email = lower\(u\.email\)/);
});

test("two proofs: inbox (code or link, 15 min) then password session after the token, with the token", () => {
  assert.match(code, /session_method_since\(array\['otp', 'magiclink', 'recovery', 'invite', 'email\/signup'\], since\)/);
  assert.match(code, /if not public\.session_method_since\(array\['password'\], t\.created_at\) then/);
  assert.match(code, /t\.user_id <> uid or t\.used_at is not null or t\.expires_at < now\(\)/);
  assert.match(code, /interval '1 hour'\) >= 10 then/);                    // attempt limit
  // Link-only accounts also finish with a password (the sign-in service stores a hash even for them): no inbox-only shortcut.
  assert.doesNotMatch(code, /perform public\.finish_verification\(uid, 'link_no_password'\)/);
  assert.doesNotMatch(code, /has_pw/);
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
    "redeem_promo(text)", "choose_sandbox_plan(text,text)", "register_class(uuid,boolean)"]) assert.ok(code.includes(`'public.${f}'`), f);
  assert.ok(!code.includes("'public.choose_sandbox_plan(text)'"), "old one-argument signature (dropped in 20261207205758)");
  for (const [f, who] of [["send_offer(uuid,uuid,numeric)", "p_freelancer"], ["add_team_member(uuid,uuid)", "p_user"], ["add_to_roster(uuid,uuid)", "p_user"], ["select_applicant(uuid,uuid)", "p_user"]])
    assert.match(code, new RegExp(`pg_temp\\.guard\\('public\\.${f.replace(/[()]/g, "\\$&")}', 'perform public\\.require_active_session\\(\\); if not public\\.user_email_verified\\(${who}\\)`), f);
  assert.match(code, /pg_temp\.patch\('public\.open_gigs\(\)', 'where auth\.uid\(\) is not null', 'where auth\.uid\(\) is not null and public\.my_email_verified\(\)'\)/);
  assert.match(code, /pg_temp\.patch\('public\.sees_discoverable\(uuid\)', 'p\.discoverable and', 'p\.discoverable and public\.user_email_verified\(p\.id\) and'\)/);
  assert.match(code, /if coalesce\(p_on, false\) then perform public\.require_verified_email\(\); end if;/);
  // Platform admin: verified replaces "email confirmed" (meaningless once confirmation is off).
  assert.match(code, /pg_temp\.patch\('public\.admin_session_state\(\)'/);
  assert.match(code, /pg_temp\.patch\('public\.admin_claim_invite\(text\)'/);
  // In-place changes refuse to apply unless the reviewed text is found exactly once.
  assert.match(code, /if n <> 1 then raise exception/);
});

test("fix 1: every guarded function signature exists in the latest migrations (drop-then-create followed)", () => {
  const files = readdirSync(new URL("../../supabase/migrations/", import.meta.url)).filter((f) => f.endsWith(".sql") && f < "20261228010000").sort();
  const live = new Set();
  const norm = (args) => args.split(",").map((a) => a.trim()).filter(Boolean).map((a) => a.replace(/\s+default\s+.*$/i, "").split(/\s+/).at(-1).toLowerCase()).join(",");
  for (const f of files) {
    const s = read(`supabase/migrations/${f}`);
    for (const m of s.matchAll(/\b(create(?:\s+or\s+replace)?\s+function|drop\s+function(?:\s+if\s+exists)?)\s+public\.([a-z0-9_]+)\s*\(([^)]*)\)/gi)) {
      const sig = `${m[2]}(${norm(m[3])})`;
      if (/^drop/i.test(m[1])) live.delete(sig); else live.add(sig);
    }
  }
  // Functions this migration creates itself are live too (they're referenced by name inside the in-place changes).
  for (const m of code.matchAll(/create or replace function public\.([a-z0-9_]+)\s*\(([^)]*)\)/gi)) live.add(`${m[1]}(${norm(m[2])})`);
  const used = [...code.matchAll(/'public\.([a-z_]+\([a-z0-9_,\[\]]*\))'/g)].map((m) => m[1]);
  assert.ok(used.length >= 17, `found ${used.length}`);
  for (const sig of used) assert.ok(live.has(sig), `${sig} is not a live function`);
});

test("fix 2: tokens are bound to the proved email; an email change invalidates open tokens and earlier proofs", () => {
  assert.match(code, /email text not null check \(email = lower\(email\)\),\s*\n\s*created_at timestamptz not null default now\(\),/);
  assert.match(code, /insert into public\.email_verification_tokens \(token_hash, user_id, email, expires_at, via_recovery\)/);
  assert.match(code, /if t\.email is distinct from \(select lower\(u\.email\) from auth\.users u where u\.id = uid\) then/);
  assert.match(code, /since := greatest\(now\(\) - interval '15 minutes', coalesce\(\(select c\.changed_at from public\.email_address_changes c where c\.user_id = uid\), '-infinity'\)\);/);
  assert.match(code, /create trigger email_verification_email_changed after update of email on auth\.users\s*for each row when \(lower\(old\.email\) is distinct from lower\(new\.email\)\)/);
  assert.match(code, /update public\.email_verification_tokens set used_at = now\(\) where user_id = new\.id and used_at is null;/);
  assert.match(code, /revoke all on public\.email_address_changes from public, anon, authenticated;/);
});

test("fix 3: protected actions, company access and protected table reads need the request's session to still exist", () => {
  assert.match(code, /exists \(select 1 from auth\.sessions s where s\.id = public\.jwt_session\(\) and s\.user_id = auth\.uid\(\)\s*and \(s\.not_after is null or s\.not_after > now\(\)\)\)/);
  const req = code.slice(code.indexOf("create or replace function public.require_verified_email"), code.indexOf("create or replace function public.my_email_verified"));
  assert.match(req, /perform public\.require_active_session\(\);/);
  assert.match(code, /select auth\.uid\(\) is not null and public\.session_active\(\) and public\.user_email_verified\(auth\.uid\(\)\);/);
  for (const fn of ["begin_email_verification", "finish_email_verification", "finish_verification"]) {
    const body = code.slice(code.indexOf(`create or replace function public.${fn}(`)); assert.match(body.slice(0, 1400), /perform public\.require_active_session\(\);/, fn);
  }
  // is_member / is_org_admin: verified email, which itself includes the live session.
  assert.match(code, /m\.user_id = auth\.uid\(\)\) and public\.my_email_verified\(\);\n\$\$;/);
  assert.match(code, /m\.role = 'admin'\) and public\.my_email_verified\(\);\n\$\$;/);
  assert.match(code, /create policy session_required on public\.%I as restrictive for all to authenticated using \(\(select public\.session_active\(\)\)\) with check \(\(select public\.session_active\(\)\)\)/);
  assert.match(code, /c\.relkind in \('r', 'p'\) and c\.relrowsecurity/);
  assert.match(code, /grant execute on function public\.session_active\(\) to authenticated;/);  // policies run as the caller
});

test("E02: membership and roster access need a verified email in every helper and in the rows themselves", () => {
  for (const f of ["is_labor_coordinator(uuid)", "is_inhouse_tech(uuid)", "is_production_user()", "is_warehouse(uuid)", "sees_crew_pay(uuid)", "sees_discoverable(uuid)"])
    assert.ok(code.includes(`'public.${f}'`), f);
  assert.match(code, /execute replace\(d, src, E'\\n  select coalesce\(\(' \|\| body \|\| E'\), false\) and public\.my_email_verified\(\);\\n'\);/);
  assert.match(code, /pg_temp\.patch\('public\.can_see_post\(uuid,text\)', 'where r\.labor_org = p_org and r\.user_id = auth\.uid\(\)\)',\s*'where r\.labor_org = p_org and r\.user_id = auth\.uid\(\) and public\.my_email_verified\(\)\)'\);/);
  for (const tbl of ["memberships", "labor_roster"])
    assert.match(code, new RegExp(`create policy verified_own_rows on public\\.${tbl} as restrictive for select to authenticated\\s*using \\(user_id is distinct from auth\\.uid\\(\\) or \\(select public\\.my_email_verified\\(\\)\\)\\);`), tbl);
  const my = code.slice(code.indexOf("create or replace function public.my_email_verified"), code.indexOf("create or replace function public.signup_request_ready"));
  assert.match(my, /public\.session_active\(\) and public\.user_email_verified\(auth\.uid\(\)\)/);   // verified implies a live session
});

test("every live boolean helper that reads memberships or labor_roster for the caller is covered by E02", () => {
  const files = readdirSync(new URL("../../supabase/migrations/", import.meta.url)).filter((f) => f.endsWith(".sql") && f < "20261228010000").sort();
  const live = new Map();
  for (const f of files) {
    const s = read(`supabase/migrations/${f}`);
    for (const m of s.matchAll(/\b(create(?:\s+or\s+replace)?\s+function|drop\s+function(?:\s+if\s+exists)?)\s+public\.([a-z0-9_]+)\s*\(([^)]*)\)([\s\S]*?)(\$[a-z_]*\$)([\s\S]*?)\5/gi)) {
      if (/^drop/i.test(m[1])) { live.delete(m[2]); continue; }
      live.set(m[2], { hdr: m[4], body: m[6] });
    }
  }
  const helpers = [...live].filter(([, v]) => /returns\s+boolean/i.test(v.hdr) && /auth\.uid\(\)/.test(v.body) && /public\.(memberships|labor_roster)\b/.test(v.body)).map(([n]) => n).sort();
  assert.deepEqual(helpers, ["can_see_post", "is_inhouse_tech", "is_labor_coordinator", "is_member", "is_org_admin", "is_production_user", "is_warehouse", "sees_crew_pay", "sees_discoverable"]);
});

test("audit label comes only from the session's recorded sign-in method (never recovery_sent_at)", () => {
  assert.match(code, /recovered := public\.session_method_since\(array\['recovery'\], since\);/);
  assert.doesNotMatch(code, /recovery_sent_at/);
  assert.match(sql, /A reset typed as a code is\s*\n\s*--\s*recorded by the sign-in service as 'otp', indistinguishable from any emailed code/);
  // The label never feeds an access decision: nothing reads email_verifications.method or via_recovery except recording it.
  const uses = code.split("\n").filter((l) => /\bmethod\b|via_recovery/.test(l) && !/^\s*(--|method text|via_recovery boolean)/.test(l));
  for (const l of uses) assert.match(l, /insert into|values|excluded\.method|on conflict|case when t\.via_recovery|recovered\)|p_method|finish_verification\(uid|jsonb_build_object/, l.trim());
});

// ---- app wiring ----
test("signup signs in for basic use, emails a code and goes to /verify-email", () => {
  const a = read("src/app/signup/actions.ts");
  assert.match(a, /if \(data\.session\) \{[\s\S]*?signInWithOtp\(\{ email: v\(f, "email"\)\.toLowerCase\(\), options: \{ shouldCreateUser: false[\s\S]*?redirect\("\/verify-email\?sent=1"\);/);
});

test("freelancers with a session go straight to the dashboard before the verification email step", () => {
  const a = read("src/app/signup/actions.ts");
  assert.match(a, /if \(data\.session\) \{[\s\S]*?if \(kind === "freelancer"\) redirect\("\/"\);[\s\S]*?signInWithOtp/);
  assert.equal((a.match(/if \(kind === "freelancer"\) redirect/g) ?? []).length, 1);
  assert.match(a, /redirect\(`\/signup\?sent=1&kind=/, "no session still uses the confirmation flow");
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
  const sd = readFileSync("src/lib/shell-data.ts", "utf8");
  assert.match(sd, /isEmailVerified\(sb\),/);
  assert.match(sd, /unverified: !verified,/);
  assert.match(sh, /const \{ me, pref, adminRows, offData, notices, aeAccess, unverified, testAs \} = ud \?\? \{[\s\S]*?unverified: false/);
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

test("emailed links work in any browser, and only sign in after the person presses Continue", () => {
  const c = read("src/lib/supabase/email-link.ts"), fin = read("src/app/auth/finish/FinishLink.tsx"), act = read("src/app/auth/finish/actions.ts");
  assert.match(c, /flowType: "implicit", persistSession: false/);
  for (const [f, call] of [["signup", "signUp"], ["verify-email", "signInWithOtp"], ["login", "resetPasswordForEmail"], ["admin/signups", "resetPasswordForEmail"]])
    assert.match(read(`src/app/${f}/actions.ts`), new RegExp(`emailLinkClient\\(\\)\\.auth\\.${call}\\(`), f);
  assert.match(read("src/app/auth/callback/route.ts"), /if \(!code\) return NextResponse\.redirect\(`\$\{origin\}\/auth\/finish`\);/);
  assert.match(fin, /history\.replaceState\(null, "", window\.location\.pathname\)/);
  const check = act.slice(act.indexOf("async function checkEmailLink"), act.indexOf("async function continueFromLink"));
  assert.doesNotMatch(check, /setSession/);
  assert.match(act, /completeEmailVerification\(sb, email\)/);          // the password is still the second proof
});

test("admin: marking verified is Super Admin only, fresh, with a reason, and audited; resets never expose a password", () => {
  const m = read("supabase/migrations/20270102123803_admin_mark_email_verified.sql"), p = read("src/app/admin/signups/page.tsx");
  const fn = m.slice(m.indexOf("create function public.admin_mark_email_verified"), m.indexOf("create function public.admin_password_reset_target"));
  for (const need of ["admin_require_super(true)", "admin_account_guard_fresh(p_user)", "Say how you know", "admin_audit_write("]) assert.ok(fn.includes(need), need);
  assert.match(m, /revoke all on function [^;]+ from public, anon, authenticated;/);
  assert.doesNotMatch(m, /encrypted_password/);
  assert.match(p, /\{isSuper && !self && <form action=\{markEmailVerified\}/);
});
