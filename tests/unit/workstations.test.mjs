// Account workstations: hierarchy rules (src/lib/workstation.ts) and the menu wiring behind the `workstations` switch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { workstations, currentWorkstation, PLATFORM_ROUTES } from "../../src/lib/workstation.ts";

const shell = readFileSync("src/app/Shell.tsx", "utf8");
const mobile = readFileSync("src/app/MobileMenu.tsx", "utf8");
const base = { isFreelancer: false, memberships: [], inhouseTech: false, admin: null, platformAe: false };
const org = (kind, extra = {}) => ({ org_id: `${kind}-1`, role: "member", department: null, orgs: { name: `${kind} co`, kind }, ...extra });
const keys = (list) => list.map((w) => `${w.key}[${w.subs.map((s) => s.key).join(",")}]`);

test("each primary workstation comes from existing data", () => {
  assert.deepEqual(keys(workstations({ ...base, isFreelancer: true })), ["freelancer[]"]);
  assert.deepEqual(keys(workstations({ ...base, isFreelancer: true, inhouseTech: true })), ["staff[]"]);
  assert.deepEqual(keys(workstations({ ...base, memberships: [org("labor")] })), ["labor_provider[]"]);
  assert.deepEqual(keys(workstations({ ...base, memberships: [org("production")] })), ["production[]"]);
  assert.deepEqual(keys(workstations({ ...base, memberships: [org("planner")] })), ["event_planner[]"]);
});

test("Labor Department sits under Production, for its members and company admins only", () => {
  assert.deepEqual(keys(workstations({ ...base, memberships: [org("production", { department: "labor" })] })), ["production[labor_department]"]);
  assert.deepEqual(keys(workstations({ ...base, memberships: [org("production", { role: "admin" })] })), ["production[labor_department]"]);
  assert.deepEqual(keys(workstations({ ...base, memberships: [org("production", { department: "warehouse" })] })), ["production[]"]);
  // A labor provider is its own workstation, never a Labor Department.
  assert.deepEqual(keys(workstations({ ...base, memberships: [org("labor", { role: "admin", department: "labor" })] })), ["labor_provider[]"]);
  // Planners have no Labor Department.
  assert.deepEqual(keys(workstations({ ...base, memberships: [org("planner", { role: "admin" })] })), ["event_planner[]"]);
});

test("company Account Executive appears only for Production and Labor Providers, and only for that company", () => {
  const ae = { ...base, companyAeOrgs: ["production-1", "labor-1", "planner-1"] };
  assert.deepEqual(keys(workstations({ ...ae, memberships: [org("production"), org("labor"), org("planner")] })),
    ["production[account_executive]", "labor_provider[account_executive]", "event_planner[]"]);
  // AE of another company: nothing here.
  assert.deepEqual(keys(workstations({ ...base, companyAeOrgs: ["other"], memberships: [org("production")] })), ["production[]"]);
  // Until the company-AE migration exists, nobody has the entry.
  assert.deepEqual(keys(workstations({ ...base, memberships: [org("production", { role: "admin" })] })), ["production[labor_department]"]);
});

test("Platform Administration: Super Admin and platform AEs, and AEs never get Super Admin", () => {
  assert.deepEqual(keys(workstations({ ...base, admin: { role: "super_admin", state: "ok" } })), ["platform[super_admin]"]);
  assert.deepEqual(keys(workstations({ ...base, platformAe: true })), ["platform[account_executive]"]);
  assert.deepEqual(keys(workstations({ ...base, admin: { role: "super_admin", state: "ok" }, platformAe: true })), ["platform[super_admin,account_executive]"]);
  // Other admin roles are Platform Administration without the Super Admin entry; an unverified admin session gets nothing.
  assert.deepEqual(keys(workstations({ ...base, admin: { role: "support_admin", state: "ok" } })), ["platform[]"]);
  assert.deepEqual(keys(workstations({ ...base, admin: { role: "super_admin", state: "reauth" } })), []);
  // Platform AE + company membership: both workstations, separately.
  assert.deepEqual(keys(workstations({ ...base, platformAe: true, memberships: [org("production")] })), ["production[]", "platform[account_executive]"]);
});

test("current workstation follows the page", () => {
  const list = workstations({ ...base, platformAe: true, admin: { role: "super_admin", state: "ok" }, memberships: [org("production")] });
  assert.equal(currentWorkstation(list, "/admin/memberships").key, "platform");
  assert.equal(currentWorkstation(list, "/account-executive").key, "platform");
  assert.equal(currentWorkstation(list, "/").key, "production");
  assert.equal(currentWorkstation(workstations({ ...base, admin: { role: "super_admin", state: "ok" } }), "/").key, "platform");
  assert.equal(currentWorkstation([], "/"), null);
  assert.ok(PLATFORM_ROUTES.has("/admin") && PLATFORM_ROUTES.has("/account-executive"));
});

test("menu changes ship disabled and keep every link's own access checks", () => {
  assert.match(shell, /const wsOn = featureOn\("workstations"\) && !!user;/);
  assert.match(shell, /const companySide = wsOn \? sideItems\.filter\(\(t\) => !PLATFORM_ROUTES\.has\(t\[0\]\)\) : sideItems;/);
  assert.match(shell, /const platformSide = wsOn \?/);
  assert.match(shell, /\{here && here.key !== "platform" && <div className="ws-head"/);
  assert.match(readFileSync("src/lib/shell-data.ts", "utf8"), /featureOn\("workstations"\) \? sb\.from\("memberships"\)\.select\("org_id, department"\)\.eq\("user_id", userId\) : none,/); // the extra query runs only when on
  // The Platform group only re-arranges links that were already eligible for this person.
  assert.match(shell, /sideItems\.filter\(\(t\) => PLATFORM_ROUTES\.has\(t\[0\]\) && !isPlatformSub/);
  assert.match(shell, /aria-label="Subaccounts"/);
  assert.match(mobile, /subaccounts\.map\(link\)/);
  assert.match(mobile, /i\.group && i\.group !== ordered\[n - 1\]\?\.group/);
  assert.match(mobile, /const FIXED = workstation \? \["\/notifications", "\/", "\/messages"\] : \[\];/);
  assert.match(mobile, /\.\.\.own\.filter\(\(i\) => !FIXED\.includes\(i\.href\)\), \.\.\.rest\.filter\(\(i\) => i\.group\)\]/);
});
