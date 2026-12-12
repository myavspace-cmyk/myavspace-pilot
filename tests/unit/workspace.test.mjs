// Workspace switching (ships off): cookie validation, view memberships, stale-form rejection, and the real requireUser()
// resolution (flag fail-closed, revoked membership, other account's cookie). Pure parts run anywhere; requireUser needs CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWorkspace, viewMemberships, workspaceOrgError, defaultWorkspace, workspaceChoices } from "../../src/lib/workspace.ts";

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
test("view memberships: active first; none in personal; default = today's behavior", () => {
  assert.deepEqual(viewMemberships(M, { kind: "company", orgId: B }).map((m) => m.org_id), [B, A]);
  assert.deepEqual(viewMemberships(M, { kind: "personal" }), []);
  assert.deepEqual(defaultWorkspace(M), { kind: "company", orgId: A }); assert.deepEqual(defaultWorkspace([]), { kind: "personal" });
  assert.deepEqual(workspaceChoices(M, true).map((c) => c.value), ["personal", A, B]); assert.deepEqual(workspaceChoices(M, false).map((c) => c.value), [A, B]);
});
test("company writes: non-member rejected; stale form from another workspace rejected even when a member of both", () => {
  const s = (ws, chosen = true) => ({ workspace: ws, workspaceChosen: chosen, allMemberships: M, memberships: M });
  assert.equal(workspaceOrgError(s({ kind: "company", orgId: A }), A), null);
  assert.match(workspaceOrgError(s({ kind: "company", orgId: A }), B), /another workspace/);
  assert.match(workspaceOrgError(s({ kind: "personal" }), A), /another workspace/);
  assert.match(workspaceOrgError(s({ kind: "company", orgId: A }), "cccccccc-cccc-cccc-cccc-cccccccccccc"), /aren't a member/);
  assert.equal(workspaceOrgError(s({ kind: "company", orgId: A }, false), B), null, "no workspace chosen: unchanged (RLS decides)");
});

// ---- real requireUser() (src/lib/session.ts) with the fake client ----
let session = null; try { session = await import("../../src/lib/session.ts"); } catch (e) { if (process.env.CI) throw e; }
const { fakeSupabase } = await import("./support/fake-supabase.mjs");
const ok = (d) => ({ data: d, error: null });
async function resolve(cookie, flag, { roster = [{ labor_org: "L" }], memberships = M } = {}) {
  const sb = fakeSupabase({ user: { id: U }, tables: { profiles: ok({ id: U, full_name: "Dana" }), memberships: ok(memberships), labor_roster: ok(roster) }, rpc: { feature_on: flag } });
  globalThis.__TEST_SESSION__ = { supabase: sb }; globalThis.__TEST_COOKIES__ = cookie ? { ws: cookie } : {};
  const s = await session.requireUser(); return { s, asked: sb.calls.some((c) => c[1] === "feature_on") };
}
const skip = !session && !process.env.CI ? "TypeScript stubs not available here" : false;
test("requireUser: no cookie -> unchanged and the flag isn't even asked", { skip }, async () => {
  const { s, asked } = await resolve(null, ok(true)); assert.equal(asked, false); assert.equal(s.workspaceChosen, false); assert.equal(s.memberships[0].org_id, A);
});
test("requireUser: flag off or missing function (error) -> cookie ignored (fail closed)", { skip }, async () => {
  for (const flag of [ok(false), { data: null, error: { message: "function public.feature_on does not exist" } }]) {
    const { s } = await resolve(`${U}:${B}`, flag); assert.equal(s.workspaceChosen, false); assert.equal(s.memberships[0].org_id, A);
  }
});
test("requireUser: flag on -> valid company reorders; personal hides companies; revoked falls back", { skip }, async () => {
  let { s } = await resolve(`${U}:${B}`, ok(true)); assert.equal(s.workspaceChosen, true); assert.equal(s.memberships[0].org_id, B); assert.equal(s.allMemberships.length, 2);
  ({ s } = await resolve(`${U}:personal`, ok(true))); assert.equal(s.memberships.length, 0); assert.equal(s.isFreelancer, true); assert.equal(s.allMemberships.length, 2);
  ({ s } = await resolve(`${U}:${B}`, ok(true), { memberships: [M[0]] })); assert.equal(s.workspaceChosen, false); assert.equal(s.memberships[0].org_id, A);
});
