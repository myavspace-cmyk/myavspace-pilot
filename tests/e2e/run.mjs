// E2E orchestrator: checks the targets are loopback, seeds a fresh fictional world once, then runs every *.e2e.mjs
// with the run password passed through the environment only (masked in CI, never written to disk). Fails if any test
// mandatory case is skipped or inventory differs. Usage (inside the E2E workflow): node tests/e2e/run.mjs
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync, readdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configured, runPassword, RUN, redact } from "./lib.mjs";
import { seed, EMAIL, ORG, EVENT } from "./seed.mjs";

if (!configured) { console.error("E2E needs INT_API_URL, INT_ANON_KEY, INT_SERVICE_KEY and E2E_APP_URL (loopback only)."); process.exit(1); }
if (process.env.FIN_FIX !== "1") throw Error("V1 requires FIN_FIX=1");
const pw = runPassword();
const { D } = await seed();
const dir = mkdtempSync(join(tmpdir(), "e2e-"));
const worldFile = join(dir, "world.json");
try {
  writeFileSync(worldFile, JSON.stringify({ run: RUN, email: EMAIL, org: ORG, event: EVENT, dates: { upcoming: D(5), past: D(-5) } }));
  const files = readdirSync(new URL(".", import.meta.url)).filter((f) => f.endsWith(".e2e.mjs")).map((f) => join("tests/e2e", f));
  if (!files.length) throw Error("No E2E files");
  const r = spawnSync(process.execPath, ["--test", "--test-concurrency=1", "--test-reporter=./tests/e2e/results.mjs", ...files], {
    env: { ...process.env, E2E_REQUIRED: "1", E2E_RUN_PASSWORD: pw, E2E_RUN_ID: RUN, E2E_WORLD: worldFile }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const out = redact((r.stdout ?? "") + (r.stderr ?? ""));
  console.log(out);
  if (r.error || r.status !== 0 || !r.stdout.endsWith("V1 verified 91 mandatory passes and 42 named deferrals\n"))
    throw Error("V1 E2E verification failed");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
