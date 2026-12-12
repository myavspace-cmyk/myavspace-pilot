// Workspace switching (ships off): cookie validation, scoped memberships, write binding (org, record, personal, assignment),
// and the real requireUser() and guards (no cookie, tampered cookie, revoked membership, two companies, stale forms). Pure parts run anywhere; requireUser needs CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWorkspace, viewMemberships, workspaceOrgError, workspaceRecordError, workspacePersonalError, defaultWorkspace, workspaceChoices } from "../../src/lib/workspace.ts";

const U = "11111111-1111-1111-1111-111111111111", A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const M = [{ org_id: A, orgs: { name: "Northwind" } }, { org_id: B, orgs: { name: "Lakeside" } }];
test("cookie validation: own user, current membership, personal only for roster accounts with a company", () => {
  assert.deepEqual(parseWorkspace(`${U}:${B}`, U, M, false), { kind: "company", orgId: B });
  assert.equal(parseWorkspace(`${"2".repeat(8)}-2222-2222-2222-222222222222:${B}`, U, M, false), null, "another account's cookie");
  assert.equal(parseWorkspace(`${U}:cccccccc-cccc-cccc-cccc-cccccccccccc`, U, M, false), null, "revoked or forged org");
  assert.equal(parseWorkspace(`${U}:personal`, U, M, false), null, "personal needs a roster");
  assert.deepEqual(parseWorkspace(`${U}:personal`, U, M, true), { kind: "personal" });
  assert.equal(parseWorkspace(`${U}:personal`, U, [], true), null, "roster-only accounts already are personal");
  for (const bad of [undefined, "", "garbage", `${U}:`, `${U}:x`.padEnd(200, "x")]) assert.equal(parseWorkspace(bad, U, M, true), null);
});
test("view memberships: only the active company (other companies hidden); none in personal", () => {
  assert.deepEqual(viewMemberships(M, { kind: "company", orgId: B }).map((m) => m.org_id), [B]);
  assert.deepEqual(viewMemberships(M, { kind: "personal" }), []);
  assert.deepEqual(defaultWorkspace(M), { kind: "company", orgId: A }); assert.deepEqual(defaultWorkspace([]), { kind: "personal" });
  assert.deepEqual(workspaceChoices(M, true).map((c) => c.value), ["personal", A, B]); assert.deepEqual(workspaceChoices(M, false).map((c) => c.value), [A, B]);
});
const C = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const ctx = (ws, extra = {}) => ({ workspace: ws, workspaceActive: true, allMemberships: M, memberships: M, ...extra });
test("org writes: non-member and stale form rejected (member of both); membership error fails closed; feature off unchanged", () => {
  assert.equal(workspaceOrgError(ctx({ kind: "company", orgId: A }), A), null);
  assert.match(workspaceOrgError(ctx({ kind: "company", orgId: A }), B), /another workspace/, "stale form, two companies");
  assert.match(workspaceOrgError(ctx({ kind: "personal" }), A), /another workspace/);
  assert.match(workspaceOrgError(ctx({ kind: "company", orgId: A }), C), /aren't a member/);
  assert.match(workspaceOrgError(ctx({ kind: "personal" }, { membershipsError: true }), A), /Couldn't confirm/);
  assert.equal(workspaceOrgError(ctx({ kind: "company", orgId: A }, { workspaceActive: false }), B), null, "feature off: RLS decides");
});
test("record writes: owner must be the active company; personal, unknown owner and membership error fail closed", () => {
  assert.equal(workspaceRecordError(ctx({ kind: "company", orgId: A }), [A]), null);
  assert.match(workspaceRecordError(ctx({ kind: "company", orgId: A }), [B]), /another workspace/, "cross-company record (member of both)");
  assert.match(workspaceRecordError(ctx({ kind: "company", orgId: A }), []), /another workspace/, "record of a company you left");
  assert.match(workspaceRecordError(ctx({ kind: "company", orgId: A }), null), /Couldn't confirm/, "lookup failed");
  assert.match(workspaceRecordError(ctx({ kind: "personal" }), [A]), /personal workspace/);
  assert.match(workspaceRecordError(ctx({ kind: "company", orgId: A }, { membershipsError: true }), [A]), /Couldn't confirm/);
  assert.equal(workspaceRecordError(ctx({ kind: "company", orgId: A }, { workspaceActive: false }), null), null, "feature off");
});
test("personal writes: only from personal when the account also has a company", () => {
  assert.equal(workspacePersonalError(ctx({ kind: "personal" }, { hasPersonal: true })), null);
  assert.match(workspacePersonalError(ctx({ kind: "company", orgId: A }, { hasPersonal: true })), /personal action/);
  assert.equal(workspacePersonalError(ctx({ kind: "company", orgId: A }, { hasPersonal: false })), null, "company-only account");
  assert.equal(workspacePersonalError(ctx({ kind: "company", orgId: A }, { hasPersonal: true, workspaceActive: false })), null, "feature off");
});

// ---- real requireUser() (src/lib/session.ts) and guards with the fake client ----
let session = null, guard = null;
try { session = await import("../../src/lib/session.ts"); guard = await import("../../src/lib/workspace-guard.ts"); } catch (e) { if (process.env.CI) throw e; }
const { fakeSupabase } = await import("./support/fake-supabase.mjs");
const ok = (d) => ({ data: d, error: null }); const bad = { data: null, error: { message: "x" } };
const FREE = [{ labor_org: "L", staff: false }];
function setup(cookie, flag, { roster = FREE, memberships = ok(M), rpc = {} } = {}) {
  const sb = fakeSupabase({ user: { id: U }, tables: { profiles: ok({ id: U, full_name: "Dana" }), memberships, labor_roster: ok(roster) }, rpc: { feature_on: flag, ...rpc } });
  globalThis.__TEST_SESSION__ = { supabase: sb }; globalThis.__TEST_COOKIES__ = cookie ? { ws: cookie } : {};
  return sb;
}
async function resolve(cookie, flag, o) { const sb = setup(cookie, flag, o); const s = await session.requireUser(); return { s, asked: sb.calls.some((c) => c[1] === "feature_on") }; }
const denied = async (fn) => { try { await fn(); return null; } catch (e) { return decodeURIComponent(String(e.message).replace(/\+/g, " ")); } };
const skip = !session && !process.env.CI ? "TypeScript stubs not available here" : false;
test("requireUser: flag off or missing function -> today's behavior, cookie ignored", { skip }, async () => {
  for (const flag of [ok(false), bad]) {
    const { s } = await resolve(`${U}:${B}`, flag); assert.equal(s.workspaceActive, false); assert.equal(s.workspaceChosen, false); assert.deepEqual(s.memberships.map((m) => m.org_id), [A, B]);
  }
});
test("requireUser: flag on WITHOUT a cookie -> validated default is active and scoped", { skip }, async () => {
  const { s, asked } = await resolve(null, ok(true)); assert.equal(asked, true);
  assert.equal(s.workspaceActive, true); assert.equal(s.workspaceChosen, false); assert.deepEqual(s.memberships.map((m) => m.org_id), [A]);
});
test("requireUser: tampered, other account's, invalid or revoked cookie -> default; valid company scopes; personal hides companies", { skip }, async () => {
  for (const c of [`${U}:${C}`, `22222222-2222-2222-2222-222222222222:${B}`, "garbage", `${U}:personal-x`]) {
    const { s } = await resolve(c, ok(true)); assert.deepEqual(s.workspace, { kind: "company", orgId: A }, c);
  }
  let { s } = await resolve(`${U}:${B}`, ok(true), { memberships: ok([M[0]]) }); assert.deepEqual(s.workspace, { kind: "company", orgId: A }, "revoked B");
  ({ s } = await resolve(`${U}:${B}`, ok(true))); assert.deepEqual(s.memberships.map((m) => m.org_id), [B]);
  ({ s } = await resolve(`${U}:personal`, ok(true))); assert.equal(s.memberships.length, 0); assert.equal(s.hasPersonal, true);
  ({ s } = await resolve(`${U}:personal`, ok(true), { roster: [{ labor_org: A, staff: true }] })); assert.equal(s.workspace.kind, "company", "in-house staff rows give no personal workspace");
});
test("requireUser: membership load error with the flag on -> no company workspace (writes fail closed)", { skip }, async () => {
  const { s } = await resolve(`${U}:${A}`, ok(true), { memberships: bad }); assert.equal(s.workspaceActive, true); assert.equal(s.membershipsError, true); assert.equal(s.workspace.kind, "personal");
});
// Guards import "@/lib/session", which unit tests stub to return __TEST_SESSION__; arm it with the REAL resolved session.
async function arm(cookie, flag, o) { setup(cookie, flag, o); globalThis.__TEST_SESSION__ = await session.requireUser(); }
test("guards: org, record (cross-company, stale form, no cookie), personal and assignment writes", { skip }, async () => {
  await arm(null, ok(true), { rpc: { ws_target_orgs: ok([B]) } });
  assert.match(await denied(() => guard.guardRecord("task", "dddddddd-dddd-dddd-dddd-dddddddddddd")), /another workspace/, "no cookie still bound: B record in A workspace");
  assert.match(await denied(() => guard.guardWorkspaceOrg(B)), /another workspace/);
  await arm(`${U}:${B}`, ok(true), { rpc: { ws_target_orgs: ok([B]) } });
  assert.equal(await denied(() => guard.guardRecord("task", "dddddddd-dddd-dddd-dddd-dddddddddddd")), null);
  assert.match(await denied(() => guard.guardRecord("task", "not-a-uuid")), /Couldn't confirm/);
  assert.equal(await denied(() => guard.guardRecord("quote", "", true)), null, "optional new record");
  await arm(`${U}:${B}`, ok(true), { rpc: { ws_target_orgs: bad } });
  assert.match(await denied(() => guard.guardRecord("task", "dddddddd-dddd-dddd-dddd-dddddddddddd")), /Couldn't confirm/, "lookup error fails closed");
  await arm(`${U}:${A}`, ok(true)); assert.match(await denied(() => guard.guardPersonal()), /personal action/);
  await arm(`${U}:personal`, ok(true)); assert.equal(await denied(() => guard.guardPersonal()), null);
  assert.match(await denied(() => guard.guardRecord("task", "dddddddd-dddd-dddd-dddd-dddddddddddd")), /personal workspace/);
  await arm(`${U}:${A}`, ok(true), { rpc: { ws_target_orgs: ok([B]) } });
  assert.match(await denied(() => guard.guardAssignment("dddddddd-dddd-dddd-dddd-dddddddddddd")), /own bookings/, "freelance booking from a company workspace");
  await arm(`${U}:${A}`, ok(true), { rpc: { ws_target_orgs: ok([A]) } }); assert.equal(await denied(() => guard.guardAssignment("dddddddd-dddd-dddd-dddd-dddddddddddd")), null, "in-house booking");
  await arm(`${U}:${B}`, ok(false), { rpc: { ws_target_orgs: ok([]) } });
  for (const g of [() => guard.guardRecord("task", "x"), () => guard.guardWorkspaceOrg(B), () => guard.guardPersonal(), () => guard.guardAssignment("x")]) assert.equal(await denied(g), null, "feature off: unchanged");
});

// Staff restrictions with workspaces: the office-page guard checks the ACTIVE company only.
let office = null; try { office = await import("../../src/lib/office-guard.ts"); } catch (e) { if (process.env.CI) throw e; }
test("office pages + workspaces: in-house-tech check targets the active company; personal workspace has no company to check", { skip: skip || (!office && "not loaded") }, async () => {
  const run = async (cookie) => {
    const sb = setup(cookie, ok(true), { roster: [{ labor_org: B, staff: true }], rpc: { is_inhouse_tech: ok(true) } });
    const s = await session.requireUser();
    let r = null; try { await office.denyInhouseTech(s); } catch (e) { r = decodeURIComponent(String(e.message).replace(/\+/g, " ")); }
    return { r, checked: sb.calls.filter((c) => c[0] === "rpc" && c[1] === "is_inhouse_tech").map((c) => c[2].p_org) };
  };
  const b = await run(`${U}:${B}`); assert.deepEqual(b.checked, [B]); assert.match(b.r ?? "", /office team/, "working as the company where they're a technician: refused");
  const a = await run(`${U}:${A}`); assert.deepEqual(a.checked, [A], "working as the other company: that company is checked, not B");
});
