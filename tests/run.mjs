// Runs the browser checks one after another and prints a summary.
//   node tests/run.mjs            -> the safe set (read-only page checks)
//   node tests/run.mjs safe       -> same
//   node tests/run.mjs crew-check quotes-check   -> named checks
//   node tests/run.mjs --list     -> show every check and whether it changes data
// Settings come from the environment, or from .env.test if present (see .env.test.example).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

// safe: only reads pages, fine to run against the live pilot at any time.
// writes: creates or changes pilot data (stamped QA records, approvals, offers). Prefer a preview or fresh SHOW.
const CHECKS = {
  "account-title-check": "safe",
  "drawer-check": "safe",
  "nav-group-check": "safe",
  "radius-check": "safe",
  "watermark-check": "safe",
  "schedule-check": "safe",
  "notifications-check": "writes",
  "crew-check": "writes",
  "roster-filter-check": "writes",
  "positions-check": "writes",
  "history-invoices-check": "writes",
  "directory-admin-check": "writes",
  "staffing-positions-check": "writes",
  "sections-check": "writes",
  "findav-check": "writes",
  "suggest-plans-check": "writes",
  "pilot-e2e": "writes (needs SHOW with a sent quote)",
  "callchange-check": "writes (run after pilot-e2e on the same SHOW)",
  "checkin-check": "writes (run after pilot-e2e on the same SHOW)",
  "changes-check": "writes (needs a fresh SHOW, quote not approved)",
  "notify-check": "writes (needs a fresh SHOW with a sent quote)",
  "quotes-check": "writes (needs a fresh SHOW with no quote)",
  "gigs-check": "writes (needs a fresh SHOW and LABOR company)",
  "warehouse-prep-check": "writes (adds and removes a QA gear section on SHOW, default QA Check Show 17)",
};

const args = process.argv.slice(2);
if (args.includes("--list")) {
  for (const [n, k] of Object.entries(CHECKS)) console.log(`${n.padEnd(26)} ${k}`);
  process.exit(0);
}

const envFile = join(root, ".env.test");
const env = { ...process.env };
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && m[2] !== "" && env[m[1]] === undefined) env[m[1]] = m[2];
  }
}
const missing = ["BASE_URL", "PILOT_PW"].filter((k) => !env[k]);
if (missing.length) {
  console.error(`Missing settings: ${missing.join(", ")}. Copy .env.test.example to .env.test and fill it in.`);
  process.exit(2);
}

const names = args.length === 0 || args[0] === "safe"
  ? Object.keys(CHECKS).filter((n) => CHECKS[n] === "safe")
  : args.map((a) => a.replace(/\.mjs$/, ""));
const unknown = names.filter((n) => !CHECKS[n]);
if (unknown.length) { console.error(`Unknown checks: ${unknown.join(", ")}. Use --list.`); process.exit(2); }

mkdirSync(join(root, "shots"), { recursive: true });
const summary = [];
for (const n of names) {
  console.log(`\n=== ${n} (${CHECKS[n]}) ===`);
  const t = Date.now();
  const r = spawnSync(process.execPath, [join(here, `${n}.mjs`)], { cwd: root, env, stdio: "inherit" });
  summary.push({ n, ok: r.status === 0, s: ((Date.now() - t) / 1000).toFixed(0) });
}
console.log("\n=== Summary ===");
for (const { n, ok, s } of summary) console.log(`${ok ? "PASS" : "FAIL"}  ${n}  (${s}s)`);
process.exit(summary.every((x) => x.ok) ? 0 : 1);
