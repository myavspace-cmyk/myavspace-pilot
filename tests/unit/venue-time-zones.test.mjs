// Venue time zones (ships disabled: venue_time_zones; switch on only after database stage 1). Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMMON_ZONES, allZones, validZone } from "../../src/lib/time-zones.ts";

test("zones are real IANA names; Denver is offered; there is no default zone", () => {
  for (const z of COMMON_ZONES) assert.equal(validZone(z.zone), true, z.zone);
  assert.ok(COMMON_ZONES.some((z) => z.zone === "America/Denver"));
  assert.ok(allZones().length >= COMMON_ZONES.length);
  const picker = readFileSync("src/app/ZonePicker.tsx", "utf8");
  assert.match(picker, /required defaultValue=""/);
  assert.match(picker, /<option value="" disabled>/);
});
test("bad zones are refused before the database", () => {
  for (const z of ["", "  ", "Mars/Base", "America/Chicago'; drop table x", "x".repeat(70)]) assert.equal(validZone(z), false, z);
});
test("switched off: today's 10-argument create_brief call and no time_zone read (works on today's database)", () => {
  const act = readFileSync("src/app/find-av/actions.ts", "utf8");
  assert.match(act, /\.\.\.\(zoneOn \? \{ p_time_zone: v\("time_zone"\) \} : \{\}\)/);
  assert.match(act, /const zoneOn = featureOn\("venue_time_zones"\)/);
  const page = readFileSync("src/app/requests/page.tsx", "utf8");
  assert.match(page, /\.select\(\(zoneOn \? "time_zone, " : ""\) \+ "id, title,/);
  assert.match(page, /zoneOn && !b\.time_zone && <ZonePicker/);
  assert.match(readFileSync("src/app/find-av/page.tsx", "utf8"), /featureOn\("venue_time_zones"\) && <ZonePicker \/>/);
  const req = readFileSync("src/app/requests/actions.ts", "utf8");
  assert.ok(req.indexOf("set_brief_time_zone") < req.indexOf("select_quote_request"), "zone is set before awarding");
  assert.match(req, /if \(featureOn\("venue_time_zones"\) && zone\)/);
  delete process.env.MAVS_FEATURES;
  return import("../../src/lib/flags.ts").then(({ featureOn }) => assert.equal(featureOn("venue_time_zones"), false));
});
