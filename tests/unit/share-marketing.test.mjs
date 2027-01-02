import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shareWorkstation, shareMessage, validShareData } from "../../src/lib/share-marketing.ts";

test("share messages follow the workspace and always retain the link", () => {
  assert.equal(shareWorkstation({ freelancer: true, inhouse: false }), "freelancer");
  assert.equal(shareWorkstation({ freelancer: true, inhouse: true, kind: "production" }), "staff");
  for (const [kind, role, department, expected] of [
    ["production","member","labor","labor_department"], ["production","admin","labor","production"],
    ["labor","member",null,"labor_provider"], ["planner","member",null,"event_planner"], [undefined,undefined,null,"platform"]
  ]) assert.equal(shareWorkstation({ freelancer: false, inhouse: false, kind, role, department }), expected);
  assert.equal(shareMessage("Hello {link}", "https://example.test/r"), "Hello https://example.test/r");
  assert.equal(shareMessage("Hello", "https://example.test/r"), "Hello\nhttps://example.test/r");
});
test("share response validation rejects malformed codes and counts", () => {
  const d = { code: "00000000-0000-4000-8000-000000000001", body: "Hello", enabled: true, actions: 0, visits: 1, signups: 0 };
  assert.equal(validShareData(d), true);
  for (const bad of [{code:"../bad"}, {visits:-1}, {actions:null}, {signups:1.2}])
    assert.equal(validShareData({...d,...bad}), false);
});
test("sharing is dashboard-only and public routes do not expose admin controls", () => {
  const shell = readFileSync("src/app/Shell.tsx", "utf8");
  assert.match(shell, /active === "\/" && user && shareEligibility\.data === true && <DashboardShare workstation="freelancer"/);
  assert.match(shell, /sb\.rpc\("referral_share_eligible"\)/);
  const proxy = readFileSync("src/proxy.ts", "utf8");
  assert.match(proxy, /const PUBLIC = \["\/r\/", "\/share-preview.png"/);
  assert.match(readFileSync("src/app/page.tsx", "utf8"), /share-preview\.png/);
});
