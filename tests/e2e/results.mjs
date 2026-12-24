// Node 22 test events preserve the file, exact title and both boolean and reason-only skips.
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { createHash } from "node:crypto";
import { redact } from "./lib.mjs";

const originals = JSON.parse(readFileSync(new URL("./originals.json", import.meta.url)));
const fingerprint = createHash("sha256").update(JSON.stringify(originals)).digest("hex");
if (fingerprint !== "785f9ca5b6f10808d5e3af620d5f91b236c406cf68c401626e03d4b4c78a7b63")
  throw Error("Original #80 inventory drift");
const zone = "time zone: an event can't be created without one, and unknown zones are refused";

export const deferrals = Object.freeze({
  "tests/e2e/booking-protection.e2e.mjs": "booking-protection migration not in this stack (BOOKING_SCHEMA=1)",
  "tests/e2e/confidential-events.e2e.mjs": "confidential-events migration not in this stack (CONF_SCHEMA=1)",
  "tests/e2e/finance-integrity.e2e.mjs": "financial-integrity migration not in this stack (FIN_INTEGRITY=1)",
  "tests/e2e/gear-drafting.e2e.mjs": "gear-drafting fix (migration 4) not in this stack (GEAR_FIX=1)",
  "tests/e2e/offline.browser.e2e.mjs": "offline E2E phase not enabled (OFFLINE_E2E=1)",
  "tests/e2e/rooms-ros.e2e.mjs": "rooms/ROS migration not in this stack (ROOMS_SCHEMA=1)"
});

export default async function* report(events) {
  const pending = new Map(originals.map(([file, title, skipped]) =>
    [JSON.stringify([file, title]), skipped && title !== zone ? deferrals[file] : false]));
  let passed = 0, deferred = 0, failed = 0;
  for await (const { type, data } of events) {
    if (type === "test:fail") {
      failed++;
      yield "FAIL " + JSON.stringify([data.file && relative(process.cwd(), data.file), data.name]) + " " + redact(data.details?.error?.stack ?? data.details?.error?.message ?? "no details") + "\n";
      continue;
    }
    if (type !== "test:pass") continue;
    const key = JSON.stringify([relative(process.cwd(), data.file), data.name]);
    if (!pending.has(key) || data.todo || (data.skip ?? false) !== pending.get(key))
      throw Error("Unplanned, duplicate, TODO or incorrect skip: " + key);
    pending.delete(key);
    if (data.skip) deferred++;
    else passed++;
    yield (data.skip ? "DEFER " : "PASS ") + key + "\n";
  }
  if (failed || pending.size || passed !== 91 || deferred !== 42)
    throw Error("Incomplete V1 inventory: " + JSON.stringify([...pending.keys()]));
  yield "V1 verified 91 mandatory passes and 42 named deferrals\n";
}
