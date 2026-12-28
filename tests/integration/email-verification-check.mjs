// Isolated check of PR #147 (20261228010000_email_verification.sql) on top of #146 (20261227210000_company_signup_approval.sql).
// ONLY for a throwaway local Supabase stack (loopback URLs, local keys) with fictional @example.test accounts.
// Node built-ins and psql only. Emailed codes are read with the local sign-in service's admin "generate link" call
// (which returns the code that would be emailed), so no email is sent anywhere.
//
//   node email-verification-check.mjs pre    BEFORE both migrations (as production is today): seed existing accounts, snapshot.
//   node email-verification-check.mjs post   AFTER both migrations, email confirmation OFF in the local sign-in service.
//
// One line per check: "EV CHECK <id> <title>: PASS|FAIL|INFO - detail". INFO records a fact without failing.
// run-007: the audit label must match the proof session's recorded sign-in method (V01, R01 via a reset link, C01).
// run-006: E02 measures the impact of a session handed out for a never-confirmed account; R04/E03 expect link-only
// accounts to choose a password; U02, A02 and C04 test-script fixes.
// C01-C04 test the independent review's findings (#12 comments 8140084819, 8140567640): email change between proof
// and finish, signup sessions, revoked sessions on protected reads and RPCs, and sign-out.
// Ends with "EV RESULT: PASS|FAIL pass=… fail=… info=… checks=… expected=…"; exits 1 on any FAIL.
// Env: INT_API_URL, INT_ANON_KEY, INT_SERVICE_KEY, INT_DB_URL (loopback only), EV_PW, EV_OTHER_PW, EV_STATE.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { checkLocalUrl } from "./local-url.mjs";

const phase = process.argv[2];
if (!["pre", "post"].includes(phase)) { console.error("usage: pre | post"); process.exit(2); }
const API = checkLocalUrl(process.env.INT_API_URL), ANON = process.env.INT_ANON_KEY, SERVICE = process.env.INT_SERVICE_KEY;
const DB = process.env.INT_DB_URL ?? "";
if (!/^postgres(ql)?:\/\/postgres:[A-Za-z0-9._~-]+@127\.0\.0\.1:54322\/postgres$/.test(DB)) { console.error("database URL must be the loopback stack"); process.exit(2); }
const PW = process.env.EV_PW ?? "", OTHER = process.env.EV_OTHER_PW ?? "", STATE = process.env.EV_STATE ?? "";
if (PW.length < 16 || OTHER.length < 16 || PW === OTHER || !STATE) { console.error("EV_PW, EV_OTHER_PW (distinct, 16+) and EV_STATE are required"); process.exit(2); }

// ---------- helpers ----------
const E = (n) => `${n}@example.test`;
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const sql = (text) => execFileSync("psql", ["-X", "-At", "-q", "-v", "ON_ERROR_STOP=1", DB, "-c", text], { encoding: "utf8" }).trim();
const one = (text) => sql(text).split("\n")[0] ?? "";
const redact = (s) => String(s).split(PW).join("[pw]").split(OTHER).join("[pw2]").split(SERVICE).join("[service]").split(ANON).join("[anon]")
  .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[jwt]").replace(/\b[0-9a-f]{64}\b/g, "[token]");
async function http(path, { method = "POST", body, key = ANON, token } = {}) {
  const r = await fetch(API + path, { method, redirect: "error",
    headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: r.status, json, text };
}
const ok = (r) => r.status >= 200 && r.status < 300;
const msg = (r) => redact(r.json?.message ?? r.json?.msg ?? r.json?.error_description ?? r.json?.error ?? r.text).slice(0, 160);
const signup = (email, password) => http("/auth/v1/signup", { body: { email, password } });
const login = (email, password) => http("/auth/v1/token?grant_type=password", { body: { email, password } });
const refresh = (rt) => http("/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: rt } });
const adminCreate = (email, password, confirmed) => http("/auth/v1/admin/users", { key: SERVICE, body: { email, ...(password ? { password } : {}), email_confirm: confirmed } });
const rpc = (fn, args, token) => http(`/rest/v1/rpc/${fn}`, { body: args ?? {}, token });
const rest = (pathq, token) => http(`/rest/v1/${pathq}`, { method: "GET", token });
const uidOf = (email) => one(`select id from auth.users where lower(email) = lower(${q(email)})`);
const memberRole = (org, email) => one(`select m.role from public.memberships m join auth.users u on u.id = m.user_id where m.org_id = ${q(org)} and lower(u.email) = lower(${q(email)})`);
const onRoster = (org, email) => one(`select count(*) from public.labor_roster r join auth.users u on u.id = r.user_id where r.labor_org = ${q(org)} and lower(u.email) = lower(${q(email)})`) === "1";
const verifiedRow = (email) => one(`select coalesce((select method from public.email_verifications v join auth.users u on u.id = v.user_id where lower(u.email) = lower(${q(email)}) and v.email = lower(u.email)), '')`);
async function session(email, password = PW) { const r = await login(email, password); if (!r.json?.access_token) throw new Error(`login ${email}: ${r.status} ${msg(r)}`); return r.json; }
/** The code the sign-in service would email (magiclink/recovery), then a session from entering it. */
async function codeSession(email, kind = "magiclink", { viaLink = false } = {}) {
  const g = await http("/auth/v1/admin/generate_link", { key: SERVICE, body: { type: kind, email } });
  const code = g.json?.email_otp ?? g.json?.properties?.email_otp;
  if (!code) throw new Error(`generate_link ${kind}: ${g.status} ${msg(g)}`);
  if (viaLink) {                                                     // what opening the emailed link does
    const th = g.json?.hashed_token ?? g.json?.properties?.hashed_token;
    const v = await http("/auth/v1/verify", { body: { type: kind, token_hash: th } });
    if (v.json?.access_token) return { ...v.json, verifiedAs: `${kind} link` };
    throw new Error(`opening the ${kind} link gave no session: ${v.status} ${msg(v)}`);
  }
  const vt = g.json?.verification_type ?? g.json?.properties?.verification_type;
  for (const type of kind === "recovery" ? ["recovery"] : [...new Set([vt, "email", "magiclink", "signup"].filter(Boolean))]) {
    const v = await http("/auth/v1/verify", { body: { type, email, token: code } });
    if (v.json?.access_token) return { ...v.json, verifiedAs: type };
  }
  throw new Error(`entering the ${kind} code gave no session`);
}
const amr = (s) => one(`select string_agg(authentication_method, ',' order by created_at) from auth.mfa_amr_claims where session_id = ${q(JSON.parse(Buffer.from(s.access_token.split(".")[1], "base64url")).session_id)}`);
const VERIFY_MSG = /Verify your email first/;
/** The label the database must record: taken only from the proof session's recorded sign-in method. */
const expectedLabel = (proofMethods) => (/\brecovery\b/.test(proofMethods) ? "reset_and_password" : "code_and_password");

const results = [];
async function check(id, title, fn) {
  let status = "PASS", detail = "";
  try { const r = await fn(); if (r && typeof r === "object") { status = r.status ?? "PASS"; detail = r.detail ?? ""; } else if (typeof r === "string") detail = r; }
  catch (e) { status = "FAIL"; detail = e.message; }
  results.push(status); console.log(`EV CHECK ${id} ${title}: ${status}${detail ? " - " + redact(detail) : ""}`);
}
const must = (cond, m) => { if (!cond) throw new Error(m); };
const info = (detail) => ({ status: "INFO", detail });

const SNAP_TABLES = [
  ["auth.users", "id, lower(email), encrypted_password, email_confirmed_at"],
  ["public.profiles", "*"], ["public.memberships", "*"], ["public.labor_roster", "*"], ["public.pilot_invites", "*"],
  ["public.signup_requests", "*"], ["public.admin_members", "*"], ["public.orgs", "*"],
];
function snapshot(cols) {
  const out = {};
  for (const [t, c] of SNAP_TABLES) {
    const list = cols?.[t] ?? (c === "*" ? sql(`select string_agg(quote_ident(column_name), ', ' order by ordinal_position) from information_schema.columns where table_schema || '.' || table_name = ${q(t)}`) : c);
    out[t] = { cols: list, count: one(`select count(*) from ${t}`), md5: one(`select md5(coalesce(string_agg(x, E'\\n' order by x), '')) from (select (row(${list}))::text as x from ${t}) s`) };
  }
  return out;
}

// ======================================================================================================== PRE
if (phase === "pre") {
  must(one(`select count(*) from supabase_migrations.schema_migrations where version in ('20261227210000','20261228010000')`) === "0", "pre phase must run BEFORE both migrations");
  const W = { orgs: {} };
  for (const [k, name, kind] of [["A", "Acme Productions (test)", "production"], ["L", "Lumen Labor (test)", "labor"], ["B", "Beacon Planning (test)", "planner"]])
    W.orgs[k] = one(`insert into public.orgs (name, kind) values (${q(name)}, ${q(kind)}) returning id`);
  const invite = (email, cols) => sql(`insert into public.pilot_invites (email, full_name, ${Object.keys(cols).join(", ")}) values (${q(email)}, ${q(email.split("@")[0])}, ${Object.values(cols).map(q).join(", ")})`);
  invite(E("alice"), { org_id: W.orgs.A, role: "admin" });
  invite(E("bob"), { org_id: W.orgs.A, role: "member" });
  invite(E("lara"), { org_id: W.orgs.L, role: "admin" });
  invite(E("fred"), { freelancer_of: W.orgs.L });
  invite(E("eve"), { independent: "true" });
  invite(E("uma"), { org_id: W.orgs.A, role: "member" });   // existing account that never confirmed (sign-in link never opened)
  invite(E("pat"), { independent: "true" });
  invite(E("pete"), { independent: "true", platform_admin: "true" });
  invite(E("lena"), { independent: "true" });               // will be created without a password
  for (const n of ["alice", "bob", "lara", "fred", "eve", "pat"]) { const r = await adminCreate(E(n), PW, true); must(ok(r), `create ${n}: ${r.status} ${msg(r)}`); }
  { const r = await adminCreate(E("uma"), null, false); must(ok(r), `create uma: ${r.status} ${msg(r)}`); }
  sql(`insert into public.admin_members (user_id, role, permissions, status) select id, 'super_admin', array['accounts','billing','content','support'], 'active' from auth.users where email = ${q(E("pat"))}`);
  const alice = (await session(E("alice"))).access_token, lara = (await session(E("lara"))).access_token;
  for (const [tok, email, org, free, role] of [[alice, E("ina"), W.orgs.A, false, "admin"], [alice, E("ivy"), W.orgs.A, false, "member"], [lara, E("fay"), W.orgs.L, true, "member"]]) {
    const r = await rpc("create_invite", { p_email: email, p_full_name: email.split("@")[0], p_org: org, p_as_freelancer: free, p_role: role }, tok);
    must(ok(r), `create_invite ${email}: ${r.status} ${msg(r)}`);
  }
  await check("P01", "existing accounts seeded with today's rules", async () => {
    must(memberRole(W.orgs.A, E("alice")) === "admin" && memberRole(W.orgs.A, E("bob")) === "member" && memberRole(W.orgs.L, E("lara")) === "admin", "memberships");
    must(onRoster(W.orgs.L, E("fred")), "roster"); must(memberRole(W.orgs.A, E("uma")) === "member", "uma membership");
    must(one(`select email_confirmed_at is null from auth.users where email = ${q(E("uma"))}`) === "t", "uma should be unconfirmed");
    return "alice admin, bob member (Acme); lara admin (Lumen); fred on Lumen roster; eve, pat (super admin) confirmed; uma never confirmed, member of Acme";
  });
  const snap = snapshot();
  W.cols = Object.fromEntries(Object.entries(snap).map(([t, v]) => [t, v.cols]));
  writeFileSync(STATE, JSON.stringify({ world: W, snap }, null, 1));
  console.log("PRE SNAPSHOT " + Object.entries(snap).map(([t, v]) => `${t}=${v.count}:${v.md5.slice(0, 12)}`).join(" "));
  const bad = results.filter((x) => x === "FAIL").length;
  console.log(`EV PRE RESULT: ${bad ? "FAIL" : "PASS"} checks=${results.length} fail=${bad}`);
  if (bad || results.length !== 1) process.exit(1);
}

// ======================================================================================================== POST
if (phase === "post") {
  must(one(`select count(*) from supabase_migrations.schema_migrations where version in ('20261227210000','20261228010000')`) === "2", "post phase must run AFTER both migrations");
  const { world: W, snap: before } = JSON.parse(readFileSync(STATE, "utf8"));
  const A = W.orgs.A, L = W.orgs.L;
  const freelancerSignup = async (name) => {
    const r = await rpc("submit_signup", { p_kind: "freelancer", p_email: E(name), p_name: `${name} Test`, p_phone: "", p_city: "", p_company: "", p_company_kind: "", p_org: null, p_note: "" });
    must(ok(r), `submit_signup ${name}: ${r.status} ${msg(r)}`);
    const s = await signup(E(name), PW); must(s.json?.access_token, `signup ${name}: ${s.status} ${msg(s)}`); return s.json;
  };
  /** Code + password, the way /verify-email does it. Returns the final (password) session. */
  const verify = async (email, password = PW) => {
    const c = await codeSession(email);
    const b = await rpc("begin_email_verification", {}, c.access_token); must(ok(b), `begin: ${b.status} ${msg(b)}`);
    if (b.json?.status === "verified") return c;
    const p = await session(email, password);
    const f = await rpc("finish_email_verification", { p_token: b.json.token }, p.access_token); must(ok(f), `finish: ${f.status} ${msg(f)}`);
    return p;
  };

  // ---- existing accounts ----
  await check("X01", "existing accounts, memberships, roster, invites, requests and admins unchanged by both migrations", async () => {
    const after = snapshot(W.cols), diff = Object.keys(before).filter((t) => before[t].md5 !== after[t].md5 || before[t].count !== after[t].count);
    must(diff.length === 0, `changed: ${diff.join(", ")}`);
    return Object.entries(after).map(([t, v]) => `${t.replace(/^public\./, "")}=${v.count}`).join(" ") + " (row-for-row identical)";
  });
  await check("X02", "backfill: every account confirmed before the change is verified; the never-confirmed one is not", async () => {
    for (const n of ["alice", "bob", "lara", "fred", "eve", "pat"]) must(verifiedRow(E(n)) === "confirmed_before_change", `${n}: '${verifiedRow(E(n))}'`);
    must(verifiedRow(E("uma")) === "", "uma verified");
    return `${one(`select count(*) from public.email_verifications`)} verified (all confirmed accounts), uma unverified`;
  });
  await check("X03", "existing verified people keep full use: sign in, my_email_verified true, company functions work", async () => {
    const t = (await session(E("alice"))).access_token;
    must((await rpc("my_email_verified", {}, t)).json === true, "alice not verified");
    const m = await rest(`memberships?org_id=eq.${A}&select=user_id`, t); must(Array.isArray(m.json) && m.json.length >= 2, "alice can't see Acme members");
    for (const n of ["bob", "lara", "fred", "pat"]) await session(E(n));
  });
  await check("X04", "changing a verified account's email makes it unverified until verified again", async () => {
    const before = verifiedRow(E("eve"));
    sql(`update auth.users set email = ${q(E("eve2"))} where email = ${q(E("eve"))}`);
    const now = verifiedRow(E("eve2")); sql(`update auth.users set email = ${q(E("eve"))} where email = ${q(E("eve2"))}`);
    must(before === "confirmed_before_change" && now === "" && verifiedRow(E("eve")) === "confirmed_before_change", `before=${before} after-change=${now}`);
  });

  // ---- signup alone ----
  let nina;
  await check("S01", "signup alone: signed in for basic use, NOT verified", async () => {
    nina = await freelancerSignup("nina");
    must(one(`select email_confirmed_at is not null from auth.users where email = ${q(E("nina"))}`) === "t", "local service should auto-confirm");
    must((await rpc("my_email_verified", {}, nina.access_token)).json === false, "verified by signup");
    must(verifiedRow(E("nina")) === "", "verification row exists");
    return `session methods: ${amr(nina)}; auth 'confirmed' but MyAVSpace unverified`;
  });
  await check("S02", "a password session alone cannot start or finish verification", async () => {
    const b = await rpc("begin_email_verification", {}, nina.access_token); must(!ok(b), `begin accepted (${b.status})`);
    const f = await rpc("finish_email_verification", { p_token: randomBytes(32).toString("hex") }, nina.access_token); must(!ok(f), "finish accepted");
    must(verifiedRow(E("nina")) === "", "became verified");
    return `begin: ${msg(b)}; finish: ${msg(f)}`;
  });
  await check("S03", "the emailed code alone (no password) cannot finish verification", async () => {
    const c = await codeSession(E("nina"));
    const b = await rpc("begin_email_verification", {}, c.access_token); must(ok(b) && b.json?.status === "needs_password" && /^[0-9a-f]{64}$/.test(b.json.token), `begin: ${b.status} ${msg(b)}`);
    const f = await rpc("finish_email_verification", { p_token: b.json.token }, c.access_token);
    must(!ok(f), "finished in the code session"); must(verifiedRow(E("nina")) === "", "became verified");
    return `code session methods: ${amr(c)}; finish refused: ${msg(f)}`;
  });
  await check("S04", "another account's token, a used token and an expired token are refused", async () => {
    const other = await freelancerSignup("otto");
    const c = await codeSession(E("nina")); const b = await rpc("begin_email_verification", {}, c.access_token);
    const o = await session(E("otto"));
    must(!ok(await rpc("finish_email_verification", { p_token: b.json.token }, o.access_token)), "otto used nina's token");
    sql(`update public.email_verification_tokens set expires_at = now() - interval '1 second' where token_hash = ${q(createHash("sha256").update(b.json.token).digest("hex"))}`);
    const p = await session(E("nina"));
    must(!ok(await rpc("finish_email_verification", { p_token: b.json.token }, p.access_token)), "expired token accepted");
    must(verifiedRow(E("nina")) === "" && verifiedRow(E("otto")) === "", "someone became verified");
    void other;
  });
  await check("S05", "a password sign-in from BEFORE the code doesn't count (password must follow the code)", async () => {
    const p = await session(E("nina"));
    const c = await codeSession(E("nina")); const b = await rpc("begin_email_verification", {}, c.access_token);
    const f = await rpc("finish_email_verification", { p_token: b.json.token }, p.access_token);
    must(!ok(f), "earlier password session accepted"); must(verifiedRow(E("nina")) === "", "became verified");
    return msg(f);
  });
  await check("S06", "wrong code gives no session; too many starts in an hour are refused", async () => {
    const v = await http("/auth/v1/verify", { body: { type: "email", email: E("nina"), token: "000000" } });
    must(!v.json?.access_token, "wrong code accepted");
    const c = await codeSession(E("nina"));
    const n0 = Number(one(`select count(*) from public.email_verification_tokens where user_id = ${q(uidOf(E("nina")))} and created_at > now() - interval '1 hour'`));
    let refusedAt = 0;
    for (let i = n0; i < 12 && !refusedAt; i++) { const b = await rpc("begin_email_verification", {}, c.access_token); if (!ok(b)) refusedAt = i + 1; }
    must(refusedAt === 11, `refused at attempt ${refusedAt} (expected the 11th)`);
    sql(`delete from public.email_verification_tokens where user_id = ${q(uidOf(E("nina")))}`);   // reset for the next checks
    return `wrong code HTTP ${v.status}; 11th start refused`;
  });

  // ---- unverified: no company data, no protected actions ----
  await check("U01", "unverified person: every protected action refused with the verify message", async () => {
    const t = nina.access_token, u = randomUUID(), bad = [];
    for (const [fn, args] of [["apply_gig", { p_gig: u, p_note: "" }], ["apply_job", { p_job: u, p_note: "" }], ["respond_offer", { p_offer: u, p_accept: true }],
      ["request_evaluation", { p_org: u, p_position: u, p_note: "" }], ["redeem_promo", { p_code: "TEST" }], ["choose_sandbox_plan", { p_plan: "pro" }],
      ["register_class", { p_class: u, p_on: true }], ["set_discoverable", { p_on: true }]]) {
      const r = await rpc(fn, args, t); if (ok(r) || !VERIFY_MSG.test(msg(r))) bad.push(`${fn}: ${r.status} ${msg(r)}`);
    }
    must(bad.length === 0, bad.join("; "));
    must(!(await rpc("set_discoverable", { p_on: false }, t)).status.toString().startsWith("4"), "turning the directory OFF should still work");
    return "8 functions refused before any lookup; turning the directory off still allowed";
  });
  await check("U02", "companies can't act on an unverified person (offer, team, roster, applicant)", async () => {
    const lara = (await session(E("lara"))).access_token, alice = (await session(E("alice"))).access_token, n = uidOf(E("nina")), bad = [];
    for (const [fn, args, tok] of [["send_offer", { p_request: randomUUID(), p_freelancer: n, p_pay: 100 }, lara], ["add_to_roster", { p_labor_org: L, p_user: n }, lara],
      ["add_team_member", { p_org: A, p_user: n }, alice], ["select_applicant", { p_gig: randomUUID(), p_user: n }, lara]]) {
      const r = await rpc(fn, args, tok); if (ok(r) || !/hasn't verified/.test(msg(r))) bad.push(`${fn}: ${r.status} ${msg(r)}`);
    }
    must(bad.length === 0, bad.join("; ")); must(!onRoster(L, E("nina")) && memberRole(A, E("nina")) === "", "access granted");
    // Positive control: for a verified person the verification gate lets the call through (other business rules may
    // still refuse it, for example add_to_roster requires the person to be in the directory).
    const fred = await rpc("add_to_roster", { p_labor_org: L, p_user: uidOf(E("fred")) }, lara);
    must(ok(fred) || !/hasn't verified/.test(msg(fred)), `verified person refused by the verification gate: ${msg(fred)}`);
    return `all four refused for nina; for verified fred the gate passes (${ok(fred) ? "accepted" : msg(fred)})`;
  });
  await check("U03", "unverified people never appear in the freelancer directory", async () => {
    sql(`update public.profiles set discoverable = true where id = ${q(uidOf(E("nina")))}`);   // even if the flag were set
    const lara = (await session(E("lara"))).access_token;
    const r = await rpc("sees_discoverable", { p_user: uidOf(E("nina")) }, lara); must(r.json === false, `sees_discoverable=${r.text}`);
    const g = await rpc("open_gigs", {}, nina.access_token); must(Array.isArray(g.json) && g.json.length === 0, "open gigs listed");
  });
  let joeReq;
  await check("U04", "joining a company while unverified: request hidden from admins, no notification, can't be decided", async () => {
    let r = await rpc("submit_signup", { p_kind: "join", p_email: E("joe"), p_name: "Joe Joiner", p_phone: "", p_city: "", p_company: "", p_company_kind: "", p_org: A, p_note: "" });
    must(ok(r), `submit ${r.status} ${msg(r)}`); r = await signup(E("joe"), PW); must(r.json?.access_token, "signup");
    joeReq = one(`select id from public.signup_requests where email = ${q(E("joe"))} and org_id = ${q(A)} and status = 'pending'`); must(joeReq, "no request row");
    const alice = (await session(E("alice"))).access_token;
    const seen = await rest(`signup_requests?select=id&email=eq.${E("joe")}`, alice); must(Array.isArray(seen.json) && seen.json.length === 0, "request visible to Acme admin");
    const items = await rpc("action_items", {}, alice); must(!JSON.stringify(items.json ?? []).includes("Joe Joiner"), "in admin action items");
    must(one(`select count(*) from public.notifications n join auth.users u on u.id = n.user_id where u.email = ${q(E("alice"))} and n.title like 'Joe%'`) === "0", "admin notified");
    const d = await rpc("decide_signup", { p_id: joeReq, p_approve: true, p_role: "admin", p_reason: "" }, alice);
    must(!ok(d) && memberRole(A, E("joe")) === "", "could be approved");
    const j = (await session(E("joe"))).access_token, leak = [];
    for (const t of [`memberships?org_id=eq.${A}&select=user_id`, "labor_roster?select=user_id", "pilot_invites?select=email", "admin_members?select=user_id", "email_verifications?select=user_id", "email_verification_tokens?select=user_id"]) {
      const x = await rest(t, j); if (Array.isArray(x.json) && x.json.length) leak.push(t.split("?")[0]);
    }
    must(leak.length === 0, `visible to joe: ${leak.join(", ")}`);
    return `decide refused: ${msg(d)}`;
  });
  await check("U05", "unverified founder: new company created, but no admin access until verified", async () => {
    let r = await rpc("submit_signup", { p_kind: "company", p_email: E("nora"), p_name: "Nora Founder", p_phone: "", p_city: "", p_company: "Nova Events (test)", p_company_kind: "planner", p_org: null, p_note: "" });
    must(ok(r), `submit ${r.status}`); r = await signup(E("nora"), PW); must(r.json?.access_token, "signup");
    const org = one(`select id from public.orgs where name = 'Nova Events (test)'`); must(org, "company not created");
    must(memberRole(org, E("nora")) === "", "admin before verification");
    await verify(E("nora")); must(memberRole(org, E("nora")) === "admin", "no admin after verification");
    return "admin access attached at verification";
  });
  await check("U06", "internal verification functions and tables can't be used directly", async () => {
    const t = nina.access_token, bad = [];
    for (const [fn, args] of [["user_email_verified", { p_user: uidOf(E("alice")) }], ["grant_verified_access", { p_user: uidOf(E("nina")) }],
      ["finish_verification", { p_user: uidOf(E("nina")), p_method: "code_and_password" }], ["require_verified_email", {}], ["session_method_since", { p_methods: ["password"], p_since: "2000-01-01" }]]) {
      const r = await rpc(fn, args, t); if (ok(r)) bad.push(fn);
    }
    must(bad.length === 0, `callable: ${bad.join(", ")}`); must(verifiedRow(E("nina")) === "", "nina verified herself");
  });

  // ---- code + password works; other sessions revoked ----
  await check("V01", "code + password verifies, signs out every other session, and unlocks protected actions", async () => {
    const other1 = await session(E("nina")), other2 = await session(E("nina")); W.ninaOld = other1;
    const c = await codeSession(E("nina")); const b = await rpc("begin_email_verification", {}, c.access_token);
    must(b.json?.status === "needs_password", `begin ${msg(b)}`);
    const p = await session(E("nina"));
    const f = await rpc("finish_email_verification", { p_token: b.json.token }, p.access_token); must(ok(f), `finish ${msg(f)}`);
    const want = expectedLabel(amr(c));
    must(verifiedRow(E("nina")) === want, `label '${verifiedRow(E("nina"))}', proof session method '${amr(c)}' -> expected '${want}'`);
    must((await rpc("my_email_verified", {}, p.access_token)).json === true, "not verified for the app");
    const revoked = [];
    for (const [label, s] of [["other device 1", other1], ["other device 2", other2], ["code session", c]]) {
      const rf = await refresh(s.refresh_token), me = await http("/auth/v1/user", { method: "GET", token: s.access_token });
      if (!rf.json?.access_token && !ok(me)) revoked.push(label); else throw new Error(`${label} still active (refresh ${rf.status}, user ${me.status})`);
    }
    must(ok(await http("/auth/v1/user", { method: "GET", token: p.access_token })), "current session signed out too");
    must(ok(await rpc("set_discoverable", { p_on: true }, p.access_token)), "still blocked after verification");
    const again = await rpc("finish_email_verification", { p_token: b.json.token }, p.access_token); must(!ok(again), "token reusable");
    return `revoked: ${revoked.join(", ")}; current session kept; token single-use; methods code=${amr(c)} password=${amr(p)}`;
  });
  await check("V02", "after verification, the hidden request appears, the admin is notified, and approval works", async () => {
    await verify(E("joe"));
    const alice = (await session(E("alice"))).access_token;
    const seen = await rest(`signup_requests?select=id&email=eq.${E("joe")}`, alice); must(Array.isArray(seen.json) && seen.json.length === 1, "still hidden");
    must(one(`select count(*) from public.notifications n join auth.users u on u.id = n.user_id where u.email = ${q(E("alice"))} and n.title like 'Joe%'`) !== "0", "admin not notified");
    const d = await rpc("decide_signup", { p_id: joeReq, p_approve: true, p_role: "member", p_reason: "" }, alice); must(ok(d), `decide ${msg(d)}`);
    must(memberRole(A, E("joe")) === "member", "no membership");
  });
  await check("V03", "invitations and the freelancer roster: hidden until verified, then approved by the right admin", async () => {
    for (const n of ["ina", "fay"]) { const r = await signup(E(n), PW); must(r.json?.access_token, `signup ${n}: ${msg(r)}`); }
    const alice = (await session(E("alice"))).access_token, lara = (await session(E("lara"))).access_token;
    const hidden = (await rest(`signup_requests?select=id&email=eq.${E("ina")}`, alice)).json;
    must(Array.isArray(hidden) && hidden.length === 0, "ina's request visible before verification");
    await verify(E("ina")); await verify(E("fay"));
    const ina = one(`select id from public.signup_requests where email = ${q(E("ina"))} and org_id = ${q(A)} and status = 'pending'`);
    const fay = one(`select id from public.signup_requests where email = ${q(E("fay"))} and org_id = ${q(L)} and status = 'pending' and requested_roster`);
    must(ina && fay, "requests missing");
    must(!ok(await rpc("decide_signup", { p_id: fay, p_approve: true, p_role: "member", p_reason: "" }, alice)), "Acme admin decided a Lumen request");
    must(ok(await rpc("decide_signup", { p_id: ina, p_approve: true, p_role: "admin", p_reason: "" }, alice)), "approve ina");
    must(ok(await rpc("decide_signup", { p_id: fay, p_approve: true, p_role: "member", p_reason: "" }, lara)), "approve fay");
    must(memberRole(A, E("ina")) === "admin" && onRoster(L, E("fay")) && memberRole(L, E("fay")) === "", "access wrong");
  });

  // ---- recovery ----
  await check("R01", "someone registers another person's email: the real owner's reset link + new password takes it over", async () => {
    sql(`insert into public.pilot_invites (email, full_name, independent) values (${q(E("rosa"))}, 'rosa', true)`);
    const squat = await signup(E("rosa"), OTHER); must(squat.json?.access_token, `signup ${msg(squat)}`); W.squat = squat.json;
    let c, path = "reset link";                                              // the reset link, from the real owner's inbox
    try { c = await codeSession(E("rosa"), "recovery", { viaLink: true }); }
    catch (e) { path = `typed reset code (link not accepted: ${e.message.slice(0, 80)})`; c = await codeSession(E("rosa"), "recovery"); }
    must(ok(await http("/auth/v1/user", { method: "PUT", body: { password: PW }, token: c.access_token })), "set password");
    const b = await rpc("begin_email_verification", {}, c.access_token); must(b.json?.status === "needs_password", `begin ${msg(b)}`);
    const p = await session(E("rosa"), PW);
    must(ok(await rpc("finish_email_verification", { p_token: b.json.token }, p.access_token)), "finish");
    const want = expectedLabel(amr(c));
    must(verifiedRow(E("rosa")) === want, `label '${verifiedRow(E("rosa"))}', ${path} session method '${amr(c)}' -> expected '${want}'`);
    must(!(await refresh(squat.json.refresh_token)).json?.access_token, "squatter's session survived");
    must(!(await login(E("rosa"), OTHER)).json?.access_token, "squatter's password still works");
    return `${path}: session method ${amr(c)}; label ${verifiedRow(E("rosa"))}; squatter signed out and locked out`;
  });
  await check("R02", "the squatter alone (password, no inbox) can never verify", async () => {
    sql(`insert into public.pilot_invites (email, full_name, independent) values (${q(E("sam"))}, 'sam', true)`);
    const s = await signup(E("sam"), OTHER); must(s.json?.access_token, "signup");
    const b = await rpc("begin_email_verification", {}, s.json.access_token);
    must(!ok(b) && !/Sign in first/.test(msg(b)), `begin accepted without the inbox, or wasn't really signed in: ${msg(b)}`);
    must(verifiedRow(E("sam")) === "", "verified");
  });
  await check("R03", "password reset itself never signs anyone in or changes a password", async () => {
    const h0 = one(`select md5(encrypted_password) from auth.users where email = ${q(E("alice"))}`);
    const r = await http("/auth/v1/recover", { body: { email: E("alice") } });
    must(!r.json?.access_token && one(`select md5(encrypted_password) from auth.users where email = ${q(E("alice"))}`) === h0, "changed");
    return info(`HTTP ${r.status} (this stack sends no email)`).detail;
  });
  await check("R04", "sign-in-link-only account: the link alone doesn't verify; choosing a password then does", async () => {
    must(ok(await adminCreate(E("lena"), null, false)), "create lena");
    const c = await codeSession(E("lena"));
    const b = await rpc("begin_email_verification", {}, c.access_token); must(b.json?.status === "needs_password", `begin ${msg(b)}`);
    must(verifiedRow(E("lena")) === "", "verified by the link alone");
    must(ok(await http("/auth/v1/user", { method: "PUT", body: { password: PW }, token: c.access_token })), "choose password");
    const b2 = await rpc("begin_email_verification", {}, c.access_token); must(b2.json?.status === "needs_password", `begin again ${msg(b2)}`);
    const p = await session(E("lena"));
    must(ok(await rpc("finish_email_verification", { p_token: b2.json.token }, p.access_token)), "finish");
    must(verifiedRow(E("lena")) !== "", "not verified after choosing a password");
    return `link alone: needs a password; after choosing one: verified (${verifiedRow(E("lena"))})`;
  });

  // ---- existing never-confirmed account; duplicates ----
  await check("E01", "duplicate signup can't take over an existing confirmed account", async () => {
    const h0 = one(`select md5(encrypted_password) from auth.users where email = ${q(E("alice"))}`), r = await signup(E("alice"), OTHER);
    must(!r.json?.access_token && !(await login(E("alice"), OTHER)).json?.access_token, "takeover");
    must(one(`select md5(encrypted_password) from auth.users where email = ${q(E("alice"))}`) === h0, "password changed");
    return `refused HTTP ${r.status}`;
  });
  await check("E02", "someone signs up with a NEVER-confirmed account's email (uma, old Acme membership): no company access, no password", async () => {
    const h0 = one(`select coalesce(md5(encrypted_password), 'none') from auth.users where email = ${q(E("uma"))}`);
    const r = await signup(E("uma"), OTHER), l = await login(E("uma"), OTHER);
    const h1 = one(`select coalesce(md5(encrypted_password), 'none') from auth.users where email = ${q(E("uma"))}`);
    const bad = [];
    if (l.json?.access_token) bad.push("the signer's password signs in");
    if (h0 !== h1) bad.push("password changed");
    let who = "no session";
    if (r.json?.access_token) {
      const t = r.json.access_token, sub = JSON.parse(Buffer.from(t.split(".")[1], "base64url")).sub;
      who = sub === uidOf(E("uma")) ? "a session FOR uma's existing account" : `a session for another account (${sub === "" ? "none" : "different id"})`;
      W.umaSquat = r.json;
      if ((await rpc("my_email_verified", {}, t)).json === true) bad.push("session counts as verified");
      const mem = await rest(`memberships?select=user_id&org_id=eq.${A}`, t); if (Array.isArray(mem.json) && mem.json.length) bad.push(`Acme members readable (${mem.json.length})`);
      const org = await rest(`orgs?select=id&id=eq.${A}`, t); if (Array.isArray(org.json) && org.json.length) bad.push("Acme org readable");
      const co = await rest(`profiles?select=id&id=eq.${uidOf(E("alice"))}`, t); if (Array.isArray(co.json) && co.json.length) bad.push("co-worker profile readable");
      const inv = await rpc("create_invite", { p_email: E("zoe"), p_full_name: "zoe", p_org: A, p_as_freelancer: false, p_role: "member" }, t); if (ok(inv)) bad.push("create_invite accepted");
      const isM = await rpc("is_member", { p_org: A }, t); if (isM.json === true) bad.push("is_member true");
    }
    must(memberRole(A, E("uma")) === "member", "uma's existing membership row changed");
    must(bad.length === 0, `${who}: ${bad.join("; ")}`);
    return `signup HTTP ${r.status}: ${who} (sign-in service behaviour); it gets no company data or functions; signer's password doesn't sign in; uma's password and membership row unchanged`;
  });
  await check("E03", "uma proves her inbox and chooses a password: verified, Acme access works, the signer's session is cut off", async () => {
    const c = await codeSession(E("uma"));
    must(ok(await http("/auth/v1/user", { method: "PUT", body: { password: PW }, token: c.access_token })), "choose password");
    const b = await rpc("begin_email_verification", {}, c.access_token); must(b.json?.status === "needs_password", `begin ${msg(b)}`);
    const p = await session(E("uma"));
    must(ok(await rpc("finish_email_verification", { p_token: b.json.token }, p.access_token)), "finish");
    must(verifiedRow(E("uma")) !== "" && memberRole(A, E("uma")) === "member", "state");
    const mem = await rest(`memberships?select=user_id&org_id=eq.${A}`, p.access_token); must(Array.isArray(mem.json) && mem.json.length >= 2, "verified uma can't see Acme");
    let squat = "no signer session to check";
    if (W.umaSquat) {
      must(!(await refresh(W.umaSquat.refresh_token)).json?.access_token, "signer's session can still refresh");
      const prof = await rest(`profiles?select=id&id=eq.${uidOf(E("uma"))}`, W.umaSquat.access_token); must(!(Array.isArray(prof.json) && prof.json.length), "signer's session still reads");
      squat = "signer's session revoked (no refresh, no reads)";
    }
    return `verified (${verifiedRow(E("uma"))}); Acme access works; ${squat}`;
  });

  // ---- platform admin ----
  await check("A01", "platform admin: unverified people can't claim an admin invite; no admin title before verification", async () => {
    const tok = randomBytes(24).toString("hex");
    sql(`insert into public.admin_invites (email, role, permissions, token_hash) values (${q(E("otto"))}, 'support_admin', array['support'], encode(extensions.digest(${q(tok)}, 'sha256'), 'hex'))`);
    const o = await session(E("otto"));
    const r = await rpc("admin_claim_invite", { p_token: tok }, o.access_token);
    must(!ok(r) && /Confirm your email/.test(msg(r)), `claim: ${r.status} ${msg(r)}`);
    must(one(`select count(*) from public.admin_members where user_id = ${q(uidOf(E("otto")))}`) === "0", "admin created");
    const pe = await signup(E("pete"), PW); must(pe.json?.access_token, "pete signup");
    must(one(`select coalesce(role_title, '') from public.profiles where id = ${q(uidOf(E("pete")))}`) === "", "title before verification");
    must(one(`select count(*) from public.admin_members where user_id = ${q(uidOf(E("pete")))}`) === "0", "pete admin");
    await verify(E("pete"));
    const title = one(`select coalesce(role_title, '') from public.profiles where id = ${q(uidOf(E("pete")))}`);
    must(one(`select count(*) from public.admin_members where user_id = ${q(uidOf(E("pete")))}`) === "0", "verification made pete an admin");
    return `claim refused: ${msg(r)}; pete title after verification: "${title}" (no admin rights)`;
  });
  await check("A02", "the real platform admin's account can't be taken over by signup", async () => {
    const h0 = one(`select md5(encrypted_password) from auth.users where email = ${q(E("pat"))}`), r = await signup(E("pat"), OTHER);
    must(!r.json?.access_token && !(await login(E("pat"), OTHER)).json?.access_token, "takeover");
    must(one(`select md5(encrypted_password) from auth.users where email = ${q(E("pat"))}`) === h0, "password changed");
    must(one(`select m.role || ':' || m.status from public.admin_members m join auth.users u on u.id = m.user_id where u.email = ${q(E("pat"))}`) === "super_admin:active", "admin changed");
    return `refused (HTTP ${r.status}); password and super-admin membership unchanged`;
  });


  // ---- independent review findings (#12 comment 8140084819) ----
  await check("C01", "email change between proof and finish: old proof and open tokens are void; a new proof for the new address works", async () => {
    sql(`insert into public.pilot_invites (email, full_name, independent) values (${q(E("vera"))}, 'vera', true)`);
    await freelancerSignup("cara");
    const uid = uidOf(E("cara"));
    const c = await codeSession(E("cara"));                                   // inbox proof for cara@
    const b = await rpc("begin_email_verification", {}, c.access_token); must(b.json?.status === "needs_password", `begin ${msg(b)}`);
    const open0 = one(`select count(*) from public.email_verification_tokens where user_id = ${q(uid)} and used_at is null`);
    // Does the sign-in service apply an email change without confirming the new address (confirmation off)?
    const p0 = await session(E("cara"));
    const ch = await http("/auth/v1/user", { method: "PUT", body: { email: E("vera") }, token: p0.access_token });
    const viaApi = one(`select lower(email) from auth.users where id = ${q(uid)}`) === E("vera");
    if (!viaApi) sql(`update auth.users set email = ${q(E("vera"))} where id = ${q(uid)}`);   // same race, at the database
    const open1 = one(`select count(*) from public.email_verification_tokens where user_id = ${q(uid)} and used_at is null`);
    must(open0 === "1" && open1 === "0", `open tokens before/after the change: ${open0}/${open1}`);
    const p = await session(E("vera"));
    const f = await rpc("finish_email_verification", { p_token: b.json.token }, p.access_token);
    must(!ok(f) && verifiedRow(E("vera")) === "", `cara@'s proof verified vera@ (${msg(f)})`);
    // The code session from BEFORE the change can't start a new verification either.
    const b2 = await rpc("begin_email_verification", {}, c.access_token);
    must(!ok(b2) && verifiedRow(E("vera")) === "", `old proof started a verification: ${msg(b2)}`);
    // Positive control: a proof sent to the NEW address, plus the password, verifies the new address.
    const c2 = await codeSession(E("vera"));
    const b3 = await rpc("begin_email_verification", {}, c2.access_token); must(b3.json?.status === "needs_password", `new begin ${msg(b3)}`);
    const p2 = await session(E("vera"));
    must(ok(await rpc("finish_email_verification", { p_token: b3.json.token }, p2.access_token)), "new proof refused");
    const want = expectedLabel(amr(c2));
    must(verifiedRow(E("vera")) !== "", "new address not verified");
    must(verifiedRow(E("vera")) === want, `label '${verifiedRow(E("vera"))}', proof method '${amr(c2)}' -> expected '${want}'`);
    const how = viaApi ? `the sign-in API applied the change at once without confirming the new address (HTTP ${ch.status})`
      : `the sign-in API did not apply it (HTTP ${ch.status}: ${msg(ch)}); the change was made in the database`;
    return `${how}; open token voided; finish refused (${msg(f)}); old proof refused (${msg(b2)}); new proof for the new address verified it`;
  });
  await check("C02", "a fresh auto-confirmed signup session is not an inbox proof (incl. 'email/signup')", async () => {
    const s = await freelancerSignup("sid"), methods = amr(s);
    const b = await rpc("begin_email_verification", {}, s.access_token);
    must(!ok(b), `begin accepted a signup session (methods ${methods})`);
    must(!/otp|magiclink|recovery|invite|email\/signup/.test(methods), `signup session carries an inbox method: ${methods}`);
    return `signup session methods: ${methods}; begin refused`;
  });
  // Reads and actions through a session, used for revoked vs live comparisons.
  const probe = async (tok, uid) => ({
    profile: ((await rest(`profiles?select=id&id=eq.${uid}`, tok)).json ?? []).length ?? 0,
    notifications: Array.isArray((await rest(`notifications?select=id&user_id=eq.${uid}`, tok)).json) ? (await rest(`notifications?select=id&user_id=eq.${uid}`, tok)).json.length : -1,
    verified: (await rpc("my_email_verified", {}, tok)).json,
    discoverable: await rpc("set_discoverable", { p_on: true }, tok),
    gig: await rpc("apply_gig", { p_gig: randomUUID(), p_note: "" }, tok),
  });
  await check("C03", "revoked sessions (after takeover, after verification): protected reads return nothing and protected RPCs are refused", async () => {
    const bad = [], out = [];
    for (const [label, s, email] of [["squatter after takeover (rosa)", W.squat, E("rosa")], ["nina's other device after verification", W.ninaOld, E("nina")]]) {
      const uid = uidOf(email), live = await session(email);
      const L = await probe(live.access_token, uid), R = await probe(s.access_token, uid);
      if (L.profile !== 1 || L.verified !== true || !ok(L.discoverable)) bad.push(`${label}: live control failed (profile ${L.profile}, verified ${L.verified}, discoverable ${L.discoverable.status})`);
      if (R.profile !== 0) bad.push(`${label}: own profile readable with the revoked session`);
      if (R.notifications > 0) bad.push(`${label}: notifications readable with the revoked session`);
      if (R.verified === true) bad.push(`${label}: my_email_verified true for the revoked session`);
      for (const [fn, r] of [["set_discoverable", R.discoverable], ["apply_gig", R.gig]]) if (ok(r) || !/session has ended/.test(msg(r))) bad.push(`${label}: ${fn} not refused for the session (${r.status} ${msg(r)})`);
      out.push(`${label}: profile ${R.profile} (live ${L.profile}), RPCs refused: ${msg(R.discoverable)}`);
    }
    must(bad.length === 0, bad.join("; "));
    return out.join(" | ");
  });
  await check("C04", "signing out one session removes company data and admin functions from it at once; the admin's other session keeps working", async () => {
    const a1 = await session(E("alice")), a2 = await session(E("alice")), uid = uidOf(E("alice"));
    const members = async (t) => { const r = await rest(`memberships?select=user_id&org_id=eq.${A}`, t); return Array.isArray(r.json) ? r.json.length : 0; };
    const before = await members(a2.access_token); must(before >= 2, `control: alice sees ${before} Acme members`);
    const lo = await http("/auth/v1/logout?scope=local", { body: {}, token: a2.access_token }); must(ok(lo), `logout ${lo.status}`);
    const after = await members(a2.access_token), orgs = ((await rest(`orgs?select=id&id=eq.${A}`, a2.access_token)).json ?? []);
    const inv = await rpc("create_invite", { p_email: E("zed"), p_full_name: "zed", p_org: A, p_as_freelancer: false, p_role: "member" }, a2.access_token);
    const items = await rpc("action_items", {}, a2.access_token);
    const bad = [];
    if (after !== 0) bad.push(`Acme members still readable (${after})`);
    if (Array.isArray(orgs) && orgs.length) bad.push("Acme org row still readable");
    if (ok(inv)) bad.push("create_invite accepted");
    if (ok(items) && Array.isArray(items.json) && items.json.some((x) => JSON.stringify(x).includes("Approve or decline"))) bad.push("admin action items returned");
    if ((await rpc("my_email_verified", {}, a2.access_token)).json === true) bad.push("my_email_verified true");
    must(bad.length === 0, bad.join("; "));
    must(await members(a1.access_token) === before, "alice's other session lost access");
    must(one(`select count(*) from public.pilot_invites where email = ${q(E("zed"))}`) === "0", "invite created");
    void uid;
    return `signed-out session: Acme members ${before} -> 0, org row hidden, create_invite refused (${msg(inv)}); other session still sees ${before}`;
  });
  const n = (s) => results.filter((x) => x === s).length, expected = 32;
  const fail = n("FAIL") + (results.length === expected ? 0 : 1);
  console.log(`EV RESULT: ${fail ? "FAIL" : "PASS"} pass=${n("PASS")} fail=${n("FAIL")} info=${n("INFO")} checks=${results.length} expected=${expected}`);
  if (fail) process.exit(1);
}
