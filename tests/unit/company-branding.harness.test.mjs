// Company branding D4 revision 3: the isolation harness's own safety (MAVS-V1-D4-HARNESS-001), offline. The real
// docs/plans/company-branding.isolation-tests.sh is run with a fake `psql` first on PATH that records every call (its
// arguments and any PG*/PSQLRC/AS/FX variables it can see) and answers from files this test controls. No database:
// unsafe targets must never reach psql at all; an unproven target must stop after one read-only call; any failed,
// missing or interrupted check must give a nonzero exit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, copyFileSync, symlinkSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(".");
const H = join(ROOT, "docs/plans/company-branding.isolation-tests.sh");
const MIG = join(ROOT, "docs/plans/company-branding.migration-draft.sql");
const RB = join(ROOT, "docs/plans/company-branding.rollback-draft.sql");
const GOOD = "mavs_d4_scratch_t1";
const OK_ID = "BEGIN\ntrue|true|true|true|true\nROLLBACK\n";
const FAKE = `#!/bin/sh
d=\${FAKE_DIR:?}
{ printf 'CALL'; for a in "$@"; do printf ' [%s]' "$a"; done; echo; env | grep -E '^(PG|PSQLRC=|AS=|FX=)' | sed 's/^/ENV /'; } >> "$d/log"
case "$*" in *"begin read only"*) cat "$d/identity"; exit 0 ;; esac
[ -f "$d/hang" ] && exec sleep 30
exit 0
`;

function sandbox(identity = OK_ID) {
  const dir = mkdtempSync(join(tmpdir(), "d4h-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/psql"), FAKE); chmodSync(join(dir, "bin/psql"), 0o755);
  writeFileSync(join(dir, "identity"), identity);
  return dir;
}
const env = (dir, extra = {}) => ({ PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_DIR: dir, HOME: dir, ...extra });
const run = (dir, args, extra, script = H) => {
  const r = spawnSync("sh", [script, ...args], { env: env(dir, extra), encoding: "utf8", timeout: 60000 });
  const log = existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8") : "";
  return { code: r.status, out: r.stdout, err: r.stderr, log, calls: log.split("\n").filter((l) => l.startsWith("CALL")), envSeen: log.split("\n").filter((l) => l.startsWith("ENV ")) };
};
// a copy of the harness with one edit, laid out like the repository so its fixtures path still resolves
function variant(edit) {
  const dir = mkdtempSync(join(tmpdir(), "d4v-"));
  mkdirSync(join(dir, "docs/plans"), { recursive: true }); mkdirSync(join(dir, "tests/unit"), { recursive: true });
  symlinkSync(join(ROOT, "tests/unit/fixtures"), join(dir, "tests/unit/fixtures"));
  const p = join(dir, "docs/plans/company-branding.isolation-tests.sh");
  const s = readFileSync(H, "utf8"), t = edit(s);
  assert.notEqual(t, s, "the edit applied");
  writeFileSync(p, t);
  return p;
}
const ALWAYS_PASS = (s) => s.replace(`chk() { if printf '%s' "$3" | grep -Eq "$2"; then`, "chk() { if true; then");

test("unsafe targets are refused before any connection: psql is never called", () => {
  const targets = [
    "host=db.vfegzpurhlsdansctrpl.supabase.co dbname=postgres", "postgresql://postgres@db.example.com:5432/postgres",
    "postgres://x", "dbname=mavs_d4_scratch_t1", "mavs_d4_scratch_t1 host=evil", "mavs_d4_scratch_t1@evil",
    "mavs_d4_scratch_t1:5432", "postgres", "template1", "seeded", "vfegzpurhlsdansctrpl", "", "mavs_d4_scratch_",
    "mavs_d4_scratch_T1", "mavs_d4_scratch_t-1", "mavs_d4_scratch_t1;drop", "mavs_d4_scratch_t1'", 'mavs_d4_scratch_"x',
    "mavs_d4_scratch_t1\nhost=evil", "mavs_d4_scratch_" + "a".repeat(33), "-h", "../mavs_d4_scratch_t1",
  ];
  for (const t of targets) {
    const dir = sandbox(), r = run(dir, [t, MIG, RB]);
    assert.equal(r.code, 2, JSON.stringify(t)); assert.match(r.err, /REFUSED: .*\(nothing was run\)/, JSON.stringify(t));
    assert.equal(r.calls.length, 0, `psql reached for ${JSON.stringify(t)}`);
    rmSync(dir, { recursive: true });
  }
});

test("wrong arguments or files are refused before any connection", () => {
  const dir = sandbox();
  const other = join(dir, "company-branding.migration-draft.sql"); writeFileSync(other, "-- D4 revision 2\nbegin; commit;\n");
  const renamed = join(dir, "migration.sql"); copyFileSync(MIG, renamed);
  const link = join(dir, "l", "company-branding.migration-draft.sql"); mkdirSync(join(dir, "l")); symlinkSync(MIG, link);
  for (const [why, args] of [["no arguments", []], ["two arguments", [GOOD, MIG]], ["four arguments", [GOOD, MIG, RB, "x"]],
    ["files swapped", [GOOD, RB, MIG]], ["renamed file", [GOOD, renamed, RB]], ["symlinked file", [GOOD, link, RB]],
    ["not revision 3", [GOOD, other, RB]], ["missing file", [GOOD, join(dir, "nope", "company-branding.migration-draft.sql"), RB]]]) {
    const r = run(dir, args);
    assert.equal(r.code, 2, why); assert.equal(r.calls.length, 0, why);
  }
});

test("an unproven target stops after one read-only call (TCP server, no marker, D4 applied, wrong database, odd output)", () => {
  for (const [why, id] of [["wrong database", "BEGIN\nfalse|true|true|true|true\nROLLBACK\n"], ["TCP, not the local socket", "BEGIN\ntrue|false|true|true|true\nROLLBACK\n"],
    ["no disposable marker", "BEGIN\ntrue|true|false|true|true\nROLLBACK\n"], ["D4 already applied", "BEGIN\ntrue|true|true|false|true\nROLLBACK\n"],
    ["no fixture company", "BEGIN\ntrue|true|true|true|false\nROLLBACK\n"], ["error", "ERROR:  connection refused\n"], ["nothing", ""],
    ["extra rows", "BEGIN\ntrue|true|true|true|true\ntrue|true|true|true|true\nROLLBACK\n"]]) {
    const dir = sandbox(id), r = run(dir, [GOOD, MIG, RB]);
    assert.equal(r.code, 3, why); assert.match(r.err, /NOT DISPOSABLE/, why);
    assert.equal(r.calls.length, 1, `${why}: only the identity check ran`);
    assert.match(r.log, /^CALL .*\[-c\] \[begin read only\] \[-c\] \[select [\s\S]*\] \[-c\] \[rollback\]\n/, `${why}: read only, rolled back`);
  }
});

test("every connection: local socket, fixed port and user, the validated name, no psqlrc; environment cleared", () => {
  const dir = sandbox();
  const r = run(dir, [GOOD, MIG, RB], { PGHOSTADDR: "10.9.8.7", PGHOST: "db.evil.test", PGPORT: "6543", PGUSER: "x", PGDATABASE: "postgres", PGSERVICE: "prod",
    PGSERVICEFILE: "/tmp/x", PGPASSWORD: "p", PGOPTIONS: "-c role=x", PGARGS: "-h db.evil.test -p 6543", AS: "/bin/false", FX: "/tmp", PSQLRC: "/tmp/rc", PGSSLMODE: "disable" });
  assert.ok(r.calls.length > 60, `the run used the fake (${r.calls.length} calls)`);
  for (const c of r.calls) assert.ok(c.startsWith(`CALL [-X] [-h] [/tmp] [-p] [5499] [-U] [postgres] [-d] [${GOOD}] [-At]`), c.slice(0, 120));
  assert.deepEqual([...new Set(r.envSeen)], ["ENV PGCONNECT_TIMEOUT=5"], "no caller PG*, PSQLRC, AS or FX reaches psql");
  assert.ok(!r.calls.some((c) => /evil|6543|10\.9\.8\.7|\/bin\/false/.test(c)));
});

test("failed checks give a nonzero exit (every answer wrong)", () => {
  const dir = sandbox(), r = run(dir, [GOOD, MIG, RB]);
  assert.equal(r.code, 1);
  assert.match(r.out, /^RESULT: FAIL pass=0 fail=58 expected=58$/m);
  assert.doesNotMatch(r.out, /MISSING/);
});

test("exit 0 only when all EXPECTED checks pass; a missing check is a failure", () => {
  const dir = sandbox();
  const all = run(dir, [GOOD, MIG, RB], {}, variant(ALWAYS_PASS));
  assert.equal(all.code, 0, all.out.slice(-300));
  assert.match(all.out, /^RESULT: PASS pass=58 fail=0 expected=58$/m, "EXPECTED matches the checks in the script");
  const lines = all.out.split("\n").filter((l) => l.startsWith("PASS ")).length;
  assert.equal(lines, 58);
  for (const [why, cut] of [["one check removed", (s) => s.replace(/^chk "orgs unchanged throughout".*\n/m, "")], ["a loop shortened", (s) => s.replace('for r in anon authenticated service_role; do', "for r in anon authenticated; do")]]) {
    const r = run(dir, [GOOD, MIG, RB], {}, variant((s) => cut(ALWAYS_PASS(s))));
    assert.equal(r.code, 1, why); assert.match(r.out, /^RESULT: FAIL pass=5[67] fail=0 expected=58$/m, why); assert.match(r.out, /^MISSING: [12] check\(s\) did not run$/m, why);
  }
});

test("the background race is waited for and its result is a counted check", () => {
  const s = readFileSync(H, "utf8");
  const start = s.indexOf("TMP=$(mktemp)"), waited = s.indexOf('wait "$RACE"; RACE='), checked = s.indexOf('chk "the first save of the race committed"');
  assert.ok(start > 0 && start < waited && waited < checked, "started, awaited, then checked");
  assert.match(s, /> "\$TMP" 2>&1 &\nRACE=\$!/);
  assert.doesNotMatch(s, /\/tmp\/d4race/, "no fixed shared file");
  // with every answer wrong, the race check is one of the counted failures
  const dir = sandbox(), r = run(dir, [GOOD, MIG, RB]);
  assert.match(r.out, /^FAIL the first save of the race committed -> $/m);
});

test("an interrupted run exits 4 and reports where it stopped", async () => {
  const dir = sandbox(); writeFileSync(join(dir, "hang"), "");
  const child = spawn("sh", [H, GOOD, MIG, RB], { env: env(dir), detached: true });
  let out = ""; child.stdout.on("data", (b) => { out += b; });
  await new Promise((r) => setTimeout(r, 1500));
  process.kill(-child.pid, "SIGTERM");
  const code = await new Promise((r) => child.on("exit", (c, sig) => r(c ?? sig)));
  assert.equal(code, 4); assert.match(out, /ABORTED: interrupted after pass=0 fail=0 expected=58/);
});

test("the harness script itself: POSIX sh syntax, strict mode, no other way to a database", () => {
  assert.equal(spawnSync("sh", ["-n", H]).status, 0);
  const s = readFileSync(H, "utf8").replace(/^#.*$/gm, "");
  assert.match(s, /^set -u$/m);
  assert.equal((s.match(/\bpsql\b/g) || []).length, 1, "psql appears once: inside q()");
  assert.match(s, /^q\(\) \{ psql -X -h \/tmp -p 5499 -U postgres -d "\$DB" -At "\$@"; \}$/m);
  assert.doesNotMatch(s, /\$AS\b|\$PGARGS|as\.sh|\$\{FX:-|\$\{AS:-|\$P /, "no overridable helper or connection");
  assert.ok(s.indexOf("refuse ") < s.indexOf("q -v ON_ERROR_STOP=1 -c \"begin read only\""), "validation before the identity check");
  assert.ok(s.indexOf('"begin read only"') < s.indexOf("before=$(q "), "identity check before anything else");
});
