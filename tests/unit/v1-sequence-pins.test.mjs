import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
test("every release SQL blob matches its sequence pin", () => {
  const source = readFileSync("tests/e2e/apply-sequence.sh", "utf8");
  const pins = [...source.match(/const pins = \[([\s\S]*?)\];/)[1].matchAll(/"([0-9a-f]{40})"/g)].map(x => x[1]);
  const seq = readFileSync("tests/e2e/v1-sequence.txt");
  const expected = source.match(/digest\("hex"\) ===\s*"([0-9a-f]{64})"/)[1];
  assert.equal(createHash("sha256").update(seq).digest("hex"), expected);
  const files = seq.toString().split("\n").filter(x => x && !x.startsWith("#")).flatMap(x => x.split(" + "));
  assert.equal(files.length, pins.length);
  files.forEach((path, i) => {
    const data = readFileSync(path);
    const hash = createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
    assert.equal(hash, pins[i], path);
  });
});
