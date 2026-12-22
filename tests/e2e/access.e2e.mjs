// Cross-company and cross-role access restrictions, checked through the API exactly as each person can call it
// (their own session, row-level security and security-definer checks). Every "refused" case must return no rows or an
// error; never another company's or role's data.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, skip, world } from "./lib.mjs";

let W, c = {};
before(async () => { if (skip) return; W = await world(); for (const k of Object.keys(W.email)) c[k] = await as(W.email[k]); });
const rows = (r) => (r.error ? [] : r.data ?? []);

test("Shows: each company sees only shows it takes part in", { skip }, async () => {
  const mine = rows(await c.productionAdmin.from("events").select("id")).map((e) => e.id);
  assert.ok(mine.includes(W.event.upcoming)); assert.ok(!mine.includes(W.event.other), "no rival company's show");
  const rival = rows(await c.otherProduction.from("events").select("id")).map((e) => e.id);
  assert.ok(!rival.includes(W.event.upcoming), "rival can't see our show");
  assert.equal(rows(await c.freelancer.from("events").select("id").eq("id", W.event.upcoming)).length, 0, "unbooked freelancer sees no show");
});

test("Gear: inventory, kits and gear lists only for gear-permitted members of that production company", { skip }, async () => {
  for (const k of ["productionAdmin", "productionOffice", "warehouse"]) {
    const r = await c[k].rpc("sees_gear", { p_org: W.org.production }); assert.equal(r.data, true, `${k} sees gear`);
  }
  for (const k of ["inhouseTech", "otherProduction", "planner", "freelancer", "laborProvider"]) {
    const r = await c[k].rpc("sees_gear", { p_org: W.org.production }); assert.notEqual(r.data, true, `${k} must not see gear`);
    assert.equal(rows(await c[k].from("inventory_items").select("id").eq("org_id", W.org.production)).length, 0, `${k}: no inventory`);
    const s = await c[k].rpc("warehouse_shortages", { p_org: W.org.production }); assert.ok(s.error || !(s.data ?? []).length, `${k}: no shortages`);
  }
});

test("Quotes and money: never visible to other production companies, crew or labor", { skip }, async () => {
  for (const k of ["otherProduction", "freelancer", "laborProvider", "inhouseTech"])
    assert.equal(rows(await c[k].from("quotes").select("id").eq("event_id", W.event.upcoming)).length, 0, `${k}: no quotes`);
});

test("Admin areas: refused for every non-admin role", { skip }, async () => {
  for (const k of ["planner", "productionAdmin", "freelancer", "laborProvider"]) {
    const r = await c[k].rpc("admin_reports", { p_from: W.dates.past, p_to: W.dates.upcoming }); assert.ok(r.error, `${k}: admin_reports refused`);
  }
});

test("Direct table writes: app roles can't write protected tables directly", { skip }, async () => {
  const r = await c.freelancer.from("show_notes").insert({ event_id: W.event.past, author: c.freelancer.uid, went_well: "x" });
  assert.ok(r.error, "show_notes: write only through the checked function");
  const m = await c.productionOffice.from("memberships").insert({ org_id: W.org.production2, user_id: c.productionOffice.uid, role: "admin" });
  assert.ok(m.error, "can't add yourself to another company");
});
