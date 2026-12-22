// Synthetic events only. No suite imports, stack, browser or network calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import report, { deferrals } from "./results.mjs";

const events = JSON.parse(readFileSync(new URL("./originals.json", import.meta.url)))
  .map(([file, name, skip]) => ({ type: "test:pass", data: {
    file, name, skip: skip && !name.startsWith("time zone: an event") ? deferrals[file] : false,
  } }));
async function check(input) {
  let log = "";
  for await (const line of report(input)) log += line;
  assert.match(log, /V1 verified 91 mandatory passes and 42 named deferrals\n$/);
}
test("V1 original identities and phase dispositions", () => check(events));
for (const [name, mutate] of Object.entries({
  missing: a => a.pop(),
  duplicate: a => a.push(a[0]),
  substituted: a => { a[0].data.name = "replacement"; },
  failed: a => { a[0].type = "test:fail"; },
  todo: a => { a[0].data.todo = true; },
  skipped: a => { a[0].data.skip = true; },
  reason: a => { a[0].data.skip = "not enabled"; },
  wrongPhase: a => { a.find(e => e.data.skip).data.skip = "missing stack"; },
  unexpected: a => { a.find(e => e.data.skip).data.skip = false; },
  timezone: a => { a.find(e => e.data.name.startsWith("time zone: an event")).data.skip = true; },
})) {
  test("reject " + name, async () => {
    const input = structuredClone(events);
    mutate(input);
    await assert.rejects(check(input), /Unplanned|Incomplete|failed/);
  });
}
