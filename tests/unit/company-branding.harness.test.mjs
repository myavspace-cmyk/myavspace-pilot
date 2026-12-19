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
import { join, resolve, dirname } from "node:path";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";

const ROOT = resolve(".");
const H = join(ROOT, "docs/plans/company-branding.isolation-tests.sh");
const MIG = join(ROOT, "docs/plans/company-branding.migration-draft.sql");
const RB = join(ROOT, "docs/plans/company-branding.rollback-draft.sql");
const GOOD = "mavs_d4_scratch_t1";
const OK_ID = "BEGIN\ntrue|true|true|true|true\nROLLBACK\n";
const FAKE = `#!/bin/sh
d=\${FAKE_DIR:?}
{ printf 'CALL'; for a in "$@"; do printf ' [%s]' "$a"; done; echo; env | grep -E '^(PG|PSQLRC=|AS=|FX=)' | sed 's/^/ENV /'; } >> "$d/log"
prev=; for a in "$@"; do [ "$prev" = "-f" ] && printf 'FILE %s %s\n' "$a" "$(sha256sum < "$a" | cut -c1-64)" >> "$d/log"; prev=$a; done
case "$*" in *"begin read only"*) [ -n "\${FAKE_TAMPER:-}" ] && printf -- '-- D4 revision 3\nselect 1;\n' > "$FAKE_TAMPER"; cat "$d/identity"; exit 0 ;; esac
[ -f "$d/hang" ] && exec sleep 30
exit 0
`;

function sandbox(identity = OK_ID) {
  const dir = mkdtempSync(join(tmpdir(), "d4h-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/psql"), FAKE); chmodSync(join(dir, "bin/psql"), 0o755);
  writeFileSync(join(dir, "identity"), identity);
  mkdirSync(join(dir, "tmp"));
  return dir;
}
const env = (dir, extra = {}) => ({ PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_DIR: dir, HOME: dir, TMPDIR: join(dir, "tmp"), ...extra });
const run = (dir, args, extra, script = H) => {
  const r = spawnSync("sh", [script, ...args], { env: env(dir, extra), encoding: "utf8", timeout: 60000 });
  const log = existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8") : "";
  return { code: r.status, out: r.stdout, err: r.stderr, log, calls: log.split("\n").filter((l) => l.startsWith("CALL")), envSeen: log.split("\n").filter((l) => l.startsWith("ENV ")),
    files: log.split("\n").filter((l) => l.startsWith("FILE ")).map((l) => l.split(" ")), leftover: readdirSync(join(dir, "tmp")) };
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
  assert.match(r.out, /^RESULT: FAIL pass=0 fail=59 expected=59$/m);
  assert.doesNotMatch(r.out, /MISSING/);
});

test("exit 0 only when all EXPECTED checks pass; a missing check is a failure", () => {
  const dir = sandbox();
  const all = run(dir, [GOOD, MIG, RB], {}, variant(ALWAYS_PASS));
  assert.equal(all.code, 0, all.out.slice(-300));
  assert.match(all.out, /^RESULT: PASS pass=59 fail=0 expected=59$/m, "EXPECTED matches the checks in the script");
  const lines = all.out.split("\n").filter((l) => l.startsWith("PASS ")).length;
  assert.equal(lines, 59);
  for (const [why, cut] of [["one check removed", (s) => s.replace(/^chk "orgs unchanged throughout".*\n/m, "")], ["a loop shortened", (s) => s.replace('for r in anon authenticated service_role; do', "for r in anon authenticated; do")]]) {
    const r = run(dir, [GOOD, MIG, RB], {}, variant((s) => cut(ALWAYS_PASS(s))));
    assert.equal(r.code, 1, why); assert.match(r.out, /^RESULT: FAIL pass=5[78] fail=0 expected=59$/m, why); assert.match(r.out, /^MISSING: [12] check\(s\) did not run$/m, why);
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
  assert.equal(code, 4); assert.match(out, /ABORTED: interrupted after pass=0 fail=0 expected=59/);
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

// ---- MAVS-V1-D4-HARNESS-002: only the approved SQL, executed from verified private copies ----
const sha = (b) => createHash("sha256").update(b).digest("hex");
const PIN_MIG = readFileSync(H, "utf8").match(/^MIG_SHA256=([0-9a-f]{64})$/m)?.[1];
const PIN_RB = readFileSync(H, "utf8").match(/^RB_SHA256=([0-9a-f]{64})$/m)?.[1];
// approved-named copies of the drafts in a scratch folder, optionally edited
function drafts(dir, { mig = (x) => x, rb = (x) => x } = {}) {
  const d = mkdtempSync(join(dir, "drafts-"));
  const m = join(d, "company-branding.migration-draft.sql"), r = join(d, "company-branding.rollback-draft.sql");
  writeFileSync(m, mig(readFileSync(MIG))); writeFileSync(r, rb(readFileSync(RB)));
  return [m, r];
}
const SUBSTITUTE = () => Buffer.from("-- Company branding, D4 revision 3 (substitute)\nbegin;\nselect 1;\ncommit;\n");

test("the pins are the full SHA-256 of the committed approved drafts", () => {
  assert.match(PIN_MIG ?? "", /^[0-9a-f]{64}$/); assert.match(PIN_RB ?? "", /^[0-9a-f]{64}$/);
  assert.equal(PIN_MIG, sha(readFileSync(MIG)), "migration pin = committed draft (re-pin with review if the SQL changes)");
  assert.equal(PIN_RB, sha(readFileSync(RB)), "rollback pin = committed draft");
  assert.equal(PIN_MIG, "5339ee46b7c11398f59536858e7884cfc6ab6b0775b14212aef9930f7c29af01");
  assert.equal(PIN_RB, "3f575394348e79e0e6a6dc7468553f37173a374c8463813202148ea28d3b92e1");
});

test("substituted, modified or mixed SQL is refused before any connection: psql is never called", () => {
  const dir = sandbox();
  const flip = (b) => { const c = Buffer.from(b); c[200] ^= 1; return c; };
  const cases = [
    ["substituted migration", { mig: SUBSTITUTE }], ["substituted rollback", { rb: SUBSTITUTE }], ["both substituted", { mig: SUBSTITUTE, rb: SUBSTITUTE }],
    ["one byte appended", { mig: (b) => Buffer.concat([b, Buffer.from(" ")]) }], ["one byte changed", { mig: flip }],
    ["trailing newline added", { rb: (b) => Buffer.concat([b, Buffer.from("\n")]) }], ["one byte removed", { rb: (b) => b.subarray(0, b.length - 1) }],
    ["rollback content under the migration name", { mig: () => readFileSync(RB) }],
  ];
  for (const [why, edit] of cases) {
    const r = run(dir, [GOOD, ...drafts(dir, edit)]);
    assert.equal(r.code, 2, why); assert.match(r.err, /is not the approved D4 revision 3 draft \(sha256 [0-9a-f]{64}, expected [0-9a-f]{64}\)/, why);
    assert.equal(r.calls.length, 0, `${why}: psql reached`);
    assert.deepEqual(r.leftover, [], `${why}: nothing left in the temporary folder`);
  }
});

test("only verified private copies are executed, never the caller's files", () => {
  const dir = sandbox(), [m, rb] = drafts(dir);
  const r = run(dir, [GOOD, m, rb]);
  assert.equal(r.code, 1, "every check fails with the fake, but the run gets that far");
  assert.match(r.out, new RegExp(`verified copies: migration ${PIN_MIG}, rollback ${PIN_RB}`));
  assert.match(r.out, /harness sha256 [0-9a-f]{64}/);
  assert.equal(r.files.length, 5, "three migration runs and two rollback runs");
  const copies = new Set();
  for (const [, path, hash] of r.files) {
    assert.ok(path !== m && path !== rb, `executed the original: ${path}`);
    assert.ok(path.startsWith(join(dir, "tmp") + "/"), `executed from the private folder: ${path}`);
    assert.equal(hash, path.endsWith("/migration.sql") ? PIN_MIG : PIN_RB, path);
    copies.add(dirname(path));
  }
  assert.equal(copies.size, 1, "one private folder");
  assert.deepEqual(r.leftover, [], "the private folder is removed afterwards");
});

test("an original replaced during the run changes nothing: the verified copy is still what runs", () => {
  const dir = sandbox(), [m, rb] = drafts(dir);
  const r = run(dir, [GOOD, m, rb], { FAKE_TAMPER: m });
  assert.match(readFileSync(m, "utf8"), /select 1;/, "the original really was replaced (during the identity check)");
  assert.equal(r.files.length, 5);
  for (const [, path, hash] of r.files) { assert.notEqual(path, m); assert.equal(hash, path.endsWith("/migration.sql") ? PIN_MIG : PIN_RB, path); }
});

test("the private copies are removed on every exit: refused identity (3), interrupted (4), completed (1)", async () => {
  let dir = sandbox("BEGIN\ntrue|true|false|true|true\nROLLBACK\n");
  let r = run(dir, [GOOD, MIG, RB]);
  assert.equal(r.code, 3); assert.deepEqual(r.leftover, [], "after exit 3");
  dir = sandbox(); writeFileSync(join(dir, "hang"), "");
  const child = spawn("sh", [H, GOOD, MIG, RB], { env: env(dir), detached: true });
  await new Promise((res) => setTimeout(res, 1500));
  assert.equal(readdirSync(join(dir, "tmp")).length, 1, "the private folder exists while running");
  process.kill(-child.pid, "SIGTERM");
  assert.equal(await new Promise((res) => child.on("exit", (c, sig) => res(c ?? sig))), 4);
  assert.deepEqual(readdirSync(join(dir, "tmp")), [], "after exit 4");
  dir = sandbox(); r = run(dir, [GOOD, MIG, RB]);
  assert.equal(r.code, 1); assert.deepEqual(r.leftover, [], "after a completed run");
});

test("mutation tests: removing any of the four new safeguards is caught", () => {
  // 1. no pin check: a substituted migration would reach psql
  let dir = sandbox();
  let r = run(dir, [GOOD, ...drafts(dir, { mig: SUBSTITUTE })], {}, variant((s) => s.replace(/^  got=\$\(sha "\$1"\); \[ "\$got" = "\$3" \] \|\| refuse .*$/m, "  :")));
  // The copy re-hash still stops it (defence in depth), but not with the pinned message the substitution control
  // requires, so that control fails for this mutation.
  assert.equal(r.calls.length, 0, "the second layer (copy re-hash) still keeps it from psql");
  assert.doesNotMatch(r.err, /is not the approved D4 revision 3 draft \(sha256/, "the original-file pin check is gone: the substitution control detects this");
  assert.match(r.err, /private copies do not match/);
  // with both layers removed the substitute is executed
  dir = sandbox();
  r = run(dir, [GOOD, ...drafts(dir, { mig: SUBSTITUTE })], {}, variant((s) => s.replace(/^  got=\$\(sha "\$1"\); \[ "\$got" = "\$3" \] \|\| refuse .*$/m, "  :").replace(/^\[ "\$\(sha "\$WORK\/migration\.sql"\)" = .*$/m, ":")));
  assert.ok(r.calls.length > 0 && r.files.some(([, , h]) => h !== PIN_MIG && h !== PIN_RB), "with neither check, unapproved SQL reaches psql");
  // 2. copies not re-hashed: a copy damaged in transit (cp that appends a byte) would be executed
  const cpDamaging = (d) => { writeFileSync(join(d, "bin/cp"), '#!/bin/sh\n/bin/cp "$@" && for last; do :; done; printf x >> "$last"\n'); chmodSync(join(d, "bin/cp"), 0o755); };
  dir = sandbox(); cpDamaging(dir);
  r = run(dir, [GOOD, MIG, RB]);
  assert.equal(r.code, 2, "with the re-hash, a damaged copy is refused"); assert.match(r.err, /private copies do not match/); assert.equal(r.calls.length, 0);
  dir = sandbox(); cpDamaging(dir);
  r = run(dir, [GOOD, MIG, RB], {}, variant((s) => s.replace(/^\[ "\$\(sha "\$WORK\/migration\.sql"\)" = .*$/m, ":")));
  assert.ok(r.files.some(([, , h]) => h !== PIN_MIG && h !== PIN_RB), "without it, unapproved SQL would run");
  // 3. the caller's files executed instead of the copies
  dir = sandbox(); const [m, rb] = drafts(dir);
  r = run(dir, [GOOD, m, rb], {}, variant((s) => s.replace(/^MIG=\$WORK\/migration\.sql; RB=\$WORK\/rollback\.sql$/m, ":")));
  assert.ok(r.files.some(([, p]) => p === m || p === rb), "without the switch to copies, originals are executed");
  // 4. no cleanup
  dir = sandbox();
  r = run(dir, [GOOD, MIG, RB], {}, variant((s) => s.replace(/^trap 'if \[ -n "\$WORK" \]; then rm -rf "\$WORK"; fi' EXIT$/m, ":")));
  assert.notDeepEqual(r.leftover, [], "without the EXIT trap the copies are left behind");
});


// ---- MAVS-V1-D4-HARNESS-003: booleans compared in SQL; retained data and switch-off checked separately ----
// Runtime run MAVS-V1-D4-RUNTIME-001 (PostgreSQL 16.15) failed three checks only because a boolean joined to text with ||
// reads 'true'/'false' while the regexes expected psql's t/f display. This fake answers like a real server would for
// those queries, to show the new checks accept only the explicit 'yes' and reject the old outputs.
const NEW_CHECKS = ["settings carry no pixels", "cleared row is consistent", "re-apply kept every branding row", "re-apply leaves branding off"];
function answering(answer) {
  const dir = sandbox();
  writeFileSync(join(dir, "bin/psql"), FAKE.replace('[ -f "$d/hang" ] && exec sleep 30', `case "$*" in *"then 'yes'"*) cat "$d/answer" ;; esac\n[ -f "$d/hang" ] && exec sleep 30`));
  writeFileSync(join(dir, "answer"), answer);
  return run(dir, [GOOD, MIG, RB]);
}
test("the three corrected checks and the split one pass on 'yes' only, and are the only checks that ask for it", () => {
  const ok = answering("yes\n");
  assert.equal(ok.code, 1, "the rest still fail against the fake");
  assert.deepEqual(ok.out.split("\n").filter((l) => l.startsWith("PASS ")).map((l) => l.slice(5)), NEW_CHECKS);
  assert.match(ok.out, /^RESULT: FAIL pass=4 fail=55 expected=59$/m);
  for (const old of ["true 2\n", "true v3\n", "f8df7502dd878a9261d81c15de1641b9 false\n", "t\n", "true\n", "no: has_logo false v2\n", "yes extra\n", ""]) {
    const r = answering(old);
    assert.match(r.out, /^RESULT: FAIL pass=0 fail=59 expected=59$/m, JSON.stringify(old));
  }
});
test("no check expects a boolean joined to text; the comparisons are explicit and guarded", () => {
  const s = readFileSync(H, "utf8");
  const chks = s.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("chk \""));
  assert.ok(chks.length >= 40, `found ${chks.length} chk lines`);
  for (const l of chks) assert.doesNotMatch(l.split('" "')[1] ?? "", /^\^[tf] |[^|] [tf]\$$|^\^t v/, l.slice(0, 80));
  for (const name of NEW_CHECKS) assert.match(s, new RegExp(`^chk "${name}" "\\^yes\\$" `, "m"), name);
  assert.match(s, /then 'yes' else 'no: has_logo ' \|\| coalesce\(has_logo::text, 'null'\)/, "has_logo compared with is true");
  assert.match(s, /case when has_logo is true and logo_version = 2 then 'yes'/);
  assert.match(s, /case when logo_rgba is null and logo_width is null and logo_height is null and logo_version = 3 then 'yes'/);
  assert.match(s, /case when '\$rows' ~ '\^\[0-9a-f\]\{32\}\$' and m = '\$rows' then 'yes'/, "data kept: md5 equal and the saved md5 is real");
  assert.match(s, /case when count\(\*\) = 1 and bool_and\(enabled is false\) then 'yes'/, "off: exactly one switch row, false (not null)");
  assert.doesNotMatch(s, /re-apply kept the data and stays off/);
  assert.ok(s.indexOf('rows=$(q ') < s.indexOf('chk "rollback applies"'), "rows captured before the rollback");
});
