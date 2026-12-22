// Company branding D4: the fail-closed "seeded" snapshot script (MAVS-V1-D4-HARNESS-003, hardened by -004), offline.
// The real docs/plans/company-branding.seeded-snapshot.sh runs with fake `pg_dump` and `psql` first on PATH. They record
// every call and the environment they see, and answer from files this test controls. The fake pg_dump writes pg_dump's
// real header and trailer layout and, like real pg_dump, uses the --restrict-key it is given. With "randomkey" it
// ignores it and writes a NEW random key on every call, as pg_dump 16.10+/17.6+ does when no key is given.
// MAVS-V1-D4-HARNESS-005: acceptance requires byte-identical RAW dumps and table fingerprints. The normalised dump is
// diagnostic only. Further fakes (sed, sha256sum, cmp, diff, mv) inject tool failures, interruptions and kills.
// No database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, chmodSync, symlinkSync, readdirSync, rmSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";

const S = resolve("docs/plans/company-branding.seeded-snapshot.sh");
const real = (t) => spawnSync("sh", ["-c", `command -v ${t}`], { encoding: "utf8" }).stdout.trim();
const SH = real("sh");
const sha = (s) => createHash("sha256").update(s).digest("hex");
const md5 = (s) => createHash("md5").update(s).digest("hex");
// pg_dump's real layout (header, \restrict, body, trailer, \unrestrict), as in PostgreSQL 16.15 / 17.12 plain-format dumps
const realisticDump = (body, key = "KEY") =>
  `--\n-- PostgreSQL database dump\n--\n\n\\restrict ${key}\n\n-- Dumped from database version 16.15\n-- Dumped by pg_dump version 16.15\n\nSET statement_timeout = 0;\n\n${body}\n--\n-- PostgreSQL database dump complete\n--\n\n\\unrestrict ${key}\n\n`;
const BODY = "CREATE TABLE public.orgs (id uuid);\n\nCOPY public.orgs (id) FROM stdin;\na000\n\\.\n\nCOMMENT ON TABLE public.orgs IS 'companies';\n";
const TABLES = `public.memberships|11|${md5("m")}\npublic.orgs|4|${md5("o")}\nstorage.objects|0|empty\n`;

const DUMP = `#!/bin/sh
d=\${FAKE_DIR:?}
{ printf 'CALL pg_dump'; for a in "$@"; do printf ' [%s]' "$a"; done; echo; env | grep -E '^(PG|PSQLRC=)' | sed 's/^/ENV /'; } >> "$d/log"
[ -f "$d/dumpslow" ] && sleep 2
[ -f "$d/dumpterm" ] && kill -TERM $PPID
[ -f "$d/dumpfail" ] && { echo "pg_dump: error: connection to server failed" >&2; exit 1; }
k=; for a in "$@"; do case $a in --restrict-key=*) k=\${a#--restrict-key=} ;; esac; done
[ -f "$d/randomkey" ] && k=$(od -An -N8 -tx1 /dev/urandom | tr -d ' \\n')
if [ -f "$d/dumpraw" ]; then sed "s/KEY/$k/g" "$d/dumpraw"; else
printf -- '--\\n-- PostgreSQL database dump\\n--\\n\\n\\\\restrict %s\\n\\n-- Dumped from database version 16.15\\n-- Dumped by pg_dump version 16.15\\n\\nSET statement_timeout = 0;\\n\\n' "$k"
cat "$d/data"
printf -- '\\n--\\n-- PostgreSQL database dump complete\\n--\\n\\n\\\\unrestrict %s\\n\\n' "$k"; fi
`;
const PSQL = `#!/bin/sh
d=\${FAKE_DIR:?}
{ printf 'CALL psql'; for a in "$@"; do printf ' [%s]' "$a"; done; echo; env | grep -E '^(PG|PSQLRC=)' | sed 's/^/ENV /'; } >> "$d/log"
cat > "$d/stdin"
[ -f "$d/psqlfail" ] && { echo "psql: error: connection failed" >&2; exit 2; }
cat "$d/tables"
`;
function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), "d4s-"));
  mkdirSync(join(dir, "bin")); mkdirSync(join(dir, "out"));
  writeFileSync(join(dir, "bin/pg_dump"), DUMP); writeFileSync(join(dir, "bin/psql"), PSQL);
  chmodSync(join(dir, "bin/pg_dump"), 0o755); chmodSync(join(dir, "bin/psql"), 0o755);
  writeFileSync(join(dir, "data"), BODY); writeFileSync(join(dir, "tables"), TABLES);
  return dir;
}
// a fake tool on the sandbox PATH; REAL is the real tool, for wrappers that delegate
function fake(dir, tool, body) { const p = join(dir, "bin", tool); writeFileSync(p, `#!/bin/sh\nREAL=${real(tool)}\nd=${dir}\n${body}\n`); chmodSync(p, 0o755); }
const ENV = (dir, extra) => ({ PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_DIR: dir, HOME: dir, PGHOST: "db.example.com", PGPORT: "5432", PGDATABASE: "postgres", PGSERVICE: "prod", PSQLRC: "/x", ...extra });
const run = (dir, args, extra = {}) => {
  const r = spawnSync(SH, [S, ...args], { env: ENV(dir, extra), encoding: "utf8", timeout: 30000 });
  const log = existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8") : "";
  return { code: r.status, out: r.stdout, err: r.stderr, log, calls: log.split("\n").filter((l) => l.startsWith("CALL")) };
};
const out = (dir) => join(dir, "out");
const names = (dir) => readdirSync(out(dir)).sort();
const SNAP = ["raw.sql", "dump.sql", "tables.txt", "complete"];
const snapNames = (l) => SNAP.map((k) => `seeded.${l}.${k}`);
const both = (dir) => { const a = run(dir, ["take", "before", out(dir)]), b = run(dir, ["take", "after", out(dir)]); assert.equal(a.code, 0, a.err); assert.equal(b.code, 0, b.err); };
// rewrite a snapshot file and re-sign its marker, so only the content check under test can catch it
function forge(dir, label, k, content) {
  const f = join(out(dir), `seeded.${label}.${k}`); writeFileSync(f, content);
  const m = join(out(dir), `seeded.${label}.complete`), key = { "raw.sql": "raw", "dump.sql": "dump", "tables.txt": "tables" }[k];
  writeFileSync(m, readFileSync(m, "utf8").replace(new RegExp(`^${key} [0-9a-f]{64}$`, "m"), `${key} ${sha(content)}`));
}
const refusedCompare = (dir, why, re = /^(REFUSED|ERROR): /m) => {
  const c = run(dir, ["compare", out(dir)]);
  assert.equal(c.code, 2, `${why}: ${c.out}${c.err}`); assert.match(c.err, re, why);
  assert.doesNotMatch(c.out, /SEEDED: (UNCHANGED|CHANGED)/, why);
  return c;
};
const noLock = (dir) => assert.ok(!existsSync(join(out(dir), ".seeded-snapshot.lock")), "lock released");

// ---------------- positive controls ----------------
test("unchanged database, same fixed key: exit 0 UNCHANGED, gated on byte-identical raw dumps and tables", () => {
  const dir = sandbox(); both(dir);
  assert.deepEqual(names(dir), [...snapNames("after"), ...snapNames("before")].sort(), "exactly the four files per label; no staging left");
  const rb = readFileSync(join(out(dir), "seeded.before.raw.sql"), "utf8"), ra = readFileSync(join(out(dir), "seeded.after.raw.sql"), "utf8");
  assert.equal(rb, ra, "same pg_dump, same fixed key, same data: identical raw dumps");
  assert.match(rb, /^\\restrict mavsd4seededsnapshot$/m, "raw dump kept as written, with the fixed key");
  const d = readFileSync(join(out(dir), "seeded.before.dump.sql"), "utf8");
  assert.match(d, /^\\restrict \(normalised\)$/m); assert.match(d, /^\\unrestrict \(normalised\)$/m);
  assert.match(d, /^COMMENT ON TABLE public\.orgs IS 'companies';$/m, "comments are part of the evidence");
  const m = readFileSync(join(out(dir), "seeded.before.complete"), "utf8");
  assert.match(m, /^label before\ntime \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\nraw [0-9a-f]{64}\ndump [0-9a-f]{64}\ntables [0-9a-f]{64}\n$/);
  assert.equal(m.match(/^dump (.*)$/m)[1], sha(d)); assert.equal(m.match(/^raw (.*)$/m)[1], sha(rb));
  const c = run(dir, ["compare", out(dir)]);
  assert.equal(c.code, 0, c.out + c.err); assert.match(c.out, /^SEEDED: UNCHANGED$/m);
  assert.match(c.out, /^SAME {4}raw\.sql [0-9a-f]{64}$/m); assert.match(c.out, /^SAME {4}tables\.txt [0-9a-f]{64}$/m);
  assert.match(c.out, /^DIAGNOSTIC dump\.sql SAME \(normalised; not an acceptance criterion\)$/m);
  assert.doesNotMatch(c.out, /^(SAME|DIFFERS) +dump\.sql/m, "the normalised dump is never an acceptance line");
  assert.ok(!existsSync(join(out(dir), "seeded.diff"))); noLock(dir);
});

// ---------------- MAVS-V1-D4-HARNESS-005: the raw gate (director's review 7871508977) ----------------
const changedRawOnly = (why, before, after) => {
  const dir = sandbox();
  writeFileSync(join(dir, "dumpraw"), before); assert.equal(run(dir, ["take", "before", out(dir)]).code, 0, why);
  writeFileSync(join(dir, "dumpraw"), after); assert.equal(run(dir, ["take", "after", out(dir)]).code, 0, why);
  return dir;
};
test("a real change hidden from normalisation (\\restrict or \\unrestrict inside SQL text) is CHANGED, never UNCHANGED", () => {
  const comment = (t) => realisticDump(BODY.replace("COMMENT ON TABLE public.orgs IS 'companies';", `COMMENT ON TABLE public.orgs IS 'line one\n\\restrict ${t}\n';`));
  const fn = (t) => realisticDump(BODY + `\nCREATE FUNCTION public.note() RETURNS text LANGUAGE sql AS $$\nselect 'x'\n\\unrestrict ${t}\n$$;\n`);
  for (const [why, b, a, re] of [
    ["multiline COMMENT ON with a \\restrict line (the director's case)", comment("old description"), comment("new description"), /^\+\\restrict new description$/m],
    ["function body with a \\unrestrict line", fn("old body"), fn("new body"), /^\+\\unrestrict new body$/m],
  ]) {
    const dir = changedRawOnly(why, b, a);
    assert.equal(readFileSync(join(out(dir), "seeded.before.dump.sql"), "utf8"), readFileSync(join(out(dir), "seeded.after.dump.sql"), "utf8"), `${why}: normalised dumps are equal`);
    const c = run(dir, ["compare", out(dir)]);
    assert.equal(c.code, 1, `${why}: ${c.out}${c.err}`); assert.doesNotMatch(c.out, /UNCHANGED/, why);
    assert.match(c.out, /^DIFFERS raw\.sql before [0-9a-f]{64} after [0-9a-f]{64}$/m, why);
    assert.match(c.out, /^SAME {4}tables\.txt /m, why);
    assert.match(c.out, /^DIAGNOSTIC dump\.sql SAME \(normalised; not an acceptance criterion\)$/m, `${why}: diagnosis says the difference vanishes after normalisation`);
    assert.match(c.out, /^SEEDED: CHANGED /m, why);
    const diff = readFileSync(join(out(dir), "seeded.diff"), "utf8");
    assert.match(diff, /^--- .*seeded\.before\.raw\.sql/m, `${why}: raw diff kept`); assert.match(diff, re, why);
    assert.deepEqual(names(dir), [...snapNames("after"), ...snapNames("before"), "seeded.diff"].sort(), `${why}: every file kept`);
  }
});

test("a different \\restrict key between captures (pg_dump ignoring the fixed key) fails closed: CHANGED, not UNCHANGED", () => {
  for (const which of ["both", "after only"]) {
    const dir = sandbox();
    if (which === "both") writeFileSync(join(dir, "randomkey"), "");
    assert.equal(run(dir, ["take", "before", out(dir)]).code, 0);
    writeFileSync(join(dir, "randomkey"), ""); assert.equal(run(dir, ["take", "after", out(dir)]).code, 0);
    const c = run(dir, ["compare", out(dir)]);
    assert.equal(c.code, 1, `${which}: ${c.out}${c.err}`); assert.doesNotMatch(c.out, /UNCHANGED/, which);
    assert.match(c.out, /^DIFFERS raw\.sql /m); assert.match(c.out, /^SAME {4}tables\.txt /m);
    assert.match(c.out, /^DIAGNOSTIC dump\.sql SAME /m, `${which}: diagnosis: only the key differs`);
    assert.match(readFileSync(join(out(dir), "seeded.diff"), "utf8"), /^\+\\restrict [0-9a-f]{16}$/m);
  }
});

test("the gate needs both: changed tables with identical raw dumps is CHANGED too", () => {
  const dir = sandbox(); assert.equal(run(dir, ["take", "before", out(dir)]).code, 0);
  writeFileSync(join(dir, "tables"), TABLES.replace("|11|", "|12|")); assert.equal(run(dir, ["take", "after", out(dir)]).code, 0);
  const c = run(dir, ["compare", out(dir)]);
  assert.equal(c.code, 1); assert.match(c.out, /^SAME {4}raw\.sql /m); assert.match(c.out, /^DIFFERS tables\.txt /m); assert.doesNotMatch(c.out, /UNCHANGED/);
});

test("changed dump or changed rows: exit 1 CHANGED, every file kept, the difference written out", () => {
  for (const [why, change, re] of [
    ["dump differs", (dir) => writeFileSync(join(dir, "data"), BODY.replace("a000\n", "a000\nb111\n")), /^\+b111$/m],
    ["table rows differ", (dir) => writeFileSync(join(dir, "tables"), TABLES.replace(`public.orgs|4|${md5("o")}`, `public.orgs|5|${md5("o2")}`)), /^\+public\.orgs\|5\|/m],
  ]) {
    const dir = sandbox();
    assert.equal(run(dir, ["take", "before", out(dir)]).code, 0); change(dir); assert.equal(run(dir, ["take", "after", out(dir)]).code, 0);
    const c = run(dir, ["compare", out(dir)]);
    assert.equal(c.code, 1, why); assert.match(c.out, /^SEEDED: CHANGED \(both snapshots kept; differences in .*seeded\.diff\)$/m, why);
    assert.deepEqual(names(dir), [...snapNames("after"), ...snapNames("before"), "seeded.diff"].sort(), why);
    const diff = readFileSync(join(out(dir), "seeded.diff"), "utf8");
    assert.match(diff, re, why); assert.doesNotMatch(diff, /restrict [0-9a-f]{16}/, "the random key is never what differs");
    noLock(dir);
    const again = run(dir, ["compare", out(dir)]);
    assert.equal(again.code, 2, "an existing diff is never overwritten"); assert.match(again.err, /seeded\.diff already exists/);
  }
});

test("every call: fixed database via the local socket, read-only, environment cleared, fixed key, comments not excluded", () => {
  const dir = sandbox(); both(dir);
  const all = readFileSync(join(dir, "log"), "utf8").split("\n"), calls = all.filter((l) => l.startsWith("CALL"));
  assert.equal(calls.length, 4);
  for (const c of calls) { assert.match(c, / \[-h\] \[\/tmp\] \[-p\] \[5499\] \[-U\] \[postgres\] \[-d\] \[seeded\]/); assert.doesNotMatch(c, /example\.com|5432|--no-comments/); }
  for (const c of calls.filter((l) => l.startsWith("CALL pg_dump"))) assert.match(c, / \[-d\] \[seeded\] \[--restrict-key=mavsd4seededsnapshot\]$/);
  for (const c of calls.filter((l) => l.startsWith("CALL psql"))) assert.match(c, /^CALL psql \[-X\] /);
  const envs = all.filter((l) => l.startsWith("ENV "));
  assert.deepEqual([...new Set(envs.map((l) => l.replace(/=.*/, "")))].sort(), ["ENV PGCONNECT_TIMEOUT", "ENV PGOPTIONS"]);
  for (const l of envs.filter((l) => l.startsWith("ENV PGOPTIONS"))) assert.equal(l, "ENV PGOPTIONS=-c default_transaction_read_only=on");
  const sql = readFileSync(join(dir, "stdin"), "utf8");
  assert.match(sql, /^\\gexec$/m); assert.doesNotMatch(sql, /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke)\b/i);
});

// ---------------- the director's reproduced defects ----------------
test("reproduced defect 1: zero-byte, missing, symlinked or non-regular snapshot files are refused, never UNCHANGED", () => {
  let dir = sandbox();
  for (const l of ["before", "after"]) for (const k of ["dump.sql", "tables.txt"]) writeFileSync(join(out(dir), `seeded.${l}.${k}`), "");
  refusedCompare(dir, "four zero-byte files (the director's case)");
  dir = sandbox(); for (const l of ["before", "after"]) for (const k of SNAP) writeFileSync(join(out(dir), `seeded.${l}.${k}`), "");
  refusedCompare(dir, "all eight files zero-byte");
  for (const k of SNAP) for (const [kind, act] of [
    ["missing", (f) => unlinkSync(f)], ["empty", (f) => writeFileSync(f, "")],
    ["symlink to a valid copy", (f) => { const c = f + ".copy"; writeFileSync(c, readFileSync(f)); unlinkSync(f); symlinkSync(c, f); }],
    ["dangling symlink", (f) => { unlinkSync(f); symlinkSync(f + ".gone", f); }], ["directory", (f) => { unlinkSync(f); mkdirSync(f); }],
  ]) {
    dir = sandbox(); both(dir); act(join(out(dir), `seeded.after.${k}`));
    refusedCompare(dir, `${k} ${kind}`);
  }
});

test("reproduced defect 2: a failed, silent, short or missing hash tool is an ERROR, never UNCHANGED", () => {
  for (const [why, body] of [["exits 1", "exit 1"], ["prints nothing", "exit 0"], ["short digest", "echo 'abc123  -'"],
    ["one fixed digest for every file", `echo '${"0".repeat(64)}  -'`], ["not found (127)", "echo 'sha256sum: not found' >&2; exit 127"]]) {
    const dir = sandbox(); writeFileSync(join(dir, "data"), "x"); both(dir);
    writeFileSync(join(dir, "data"), BODY);
    // make the before/after snapshots genuinely differ, then break the hash tool for compare
    const d2 = sandbox(); assert.equal(run(d2, ["take", "after", out(d2)]).code, 0);
    for (const k of SNAP) writeFileSync(join(out(dir), `seeded.after.${k}`), readFileSync(join(out(d2), `seeded.after.${k}`)));
    fake(dir, "sha256sum", body);
    const c = refusedCompare(dir, why, /^(ERROR|REFUSED): /m);
    if (why !== "one fixed digest for every file") assert.match(c.err, /sha256sum (failed|gave no valid digest)/, why);
    fake(dir, "sha256sum", "exec $REAL \"$@\""); unlinkSync(join(dir, "bin/sha256sum"));
  }
  // and with sha256sum truly absent from PATH (a PATH holding only the other tools the script needs)
  const dir = sandbox(); both(dir);
  const only = join(dir, "only"); mkdirSync(only);
  for (const t of ["grep", "head", "tail", "wc", "cmp", "sed", "mv", "rm", "rmdir", "mkdir", "date", "mktemp", "diff", "tr", "cat"]) symlinkSync(real(t), join(only, t));
  const r = spawnSync(SH, [S, "compare", out(dir)], { env: { PATH: only, HOME: dir }, encoding: "utf8" });
  assert.equal(r.status, 2, r.stdout + r.stderr); assert.match(r.stderr, /ERROR: sha256sum failed/); assert.doesNotMatch(r.stdout, /SEEDED/);
});

test("reproduced defect 3: a failed or wrong normalisation publishes nothing and keeps the evidence", () => {
  for (const [why, body, re] of [
    ["sed exits 1 (the director's case)", "exit 1", /normalisation \(sed\) failed/],
    ["sed prints nothing", "exit 0", /not a complete snapshot file/],
    ["sed also changes a data line", '$REAL "$@" | $REAL "s/^a000$/a999/"', /normalisation changed lines other than/],
    ["sed drops a line", '$REAL "$@" | $REAL "/^SET /d"', /normalisation changed the line count/],
    ["sed drops the trailer", '$REAL "$@" | $REAL "s/dump complete/dump/"', /trailer/],
  ]) {
    const dir = sandbox(); fake(dir, "sed", body);
    const t = run(dir, ["take", "before", out(dir)]);
    assert.equal(t.code, 2, why); assert.match(t.err, re, why); assert.match(t.err, /INCOMPLETE: nothing published as seeded\.before/, why);
    const left = names(dir);
    assert.ok(!left.some((n) => /^seeded\.before\.(raw\.sql|dump\.sql|tables\.txt|complete)$/.test(n)), `${why}: nothing under snapshot names (${left})`);
    assert.equal(left.filter((n) => /^seeded\.before\.FAILED-\d{8}T\d{6}Z-\d+$/.test(n)).length, 1, `${why}: evidence kept`);
    assert.ok(!left.some((n) => n.startsWith(".staging-") || n.endsWith(".part")), `${why}: no staging or .part left behind`);
    noLock(dir);
    unlinkSync(join(dir, "bin/sed"));
    assert.equal(run(dir, ["take", "after", out(dir)]).code, 0);
    refusedCompare(dir, `${why}: compare after a failed capture`);
  }
});

// ---------------- other capture failures ----------------
test("pg_dump and psql failures, truncation and malformed output: take exits 2 and publishes nothing", () => {
  const raw = (dir, s) => writeFileSync(join(dir, "dumpraw"), s);
  for (const [why, setup, re] of [
    ["pg_dump fails", (d) => writeFileSync(join(d, "dumpfail"), ""), /pg_dump failed/],
    ["pg_dump prints nothing", (d) => raw(d, ""), /not a complete snapshot file/],
    ["truncated before the trailer", (d) => raw(d, realisticDump(BODY).split("-- PostgreSQL database dump complete")[0]), /trailer/],
    ["SQL appended after the trailer", (d) => raw(d, realisticDump(BODY) + "INSERT INTO public.orgs VALUES ('x');\n"), /does not end with pg_dump's trailer/],
    ["two dumps concatenated", (d) => raw(d, realisticDump(BODY) + realisticDump(BODY)), /2 "dump complete" trailer lines/],
    ["psql fails", (d) => writeFileSync(join(d, "psqlfail"), ""), /table fingerprint failed/],
    ["psql prints nothing", (d) => writeFileSync(join(d, "tables"), ""), /not a complete snapshot file/],
    ["malformed table line", (d) => writeFileSync(join(d, "tables"), TABLES + "public.orgs|4|0123\n"), /1 malformed line/],
    ["count 0 with a hash", (d) => writeFileSync(join(d, "tables"), `public.orgs|0|${md5("o")}\n`), /malformed/],
    ["psql error text instead of rows", (d) => writeFileSync(join(d, "tables"), "ERROR:  permission denied for table orgs\n"), /malformed/],
  ]) {
    const dir = sandbox(); setup(dir);
    const t = run(dir, ["take", "before", out(dir)]);
    assert.equal(t.code, 2, why); assert.match(t.err, re, `${why}: ${t.err}`);
    assert.ok(!names(dir).some((n) => n.startsWith("seeded.before.") && !n.includes("FAILED")), why); noLock(dir);
  }
});

test("realistic pg_dump trailer formatting: accepted as written; near-misses refused", () => {
  for (const [why, dump] of [
    ["PostgreSQL 16.15 / 17.12 layout", realisticDump(BODY)],
    ["older pg_dump without \\restrict lines", realisticDump(BODY).replace(/^\\(un)?restrict KEY\n/gm, "")],
    ["no blank line at the end", realisticDump(BODY).replace(/\n\n$/, "\n")],
  ]) {
    const dir = sandbox(); writeFileSync(join(dir, "dumpraw"), dump);
    const t = run(dir, ["take", "before", out(dir)]); assert.equal(t.code, 0, `${why}: ${t.err}`);
  }
  for (const [why, dump] of [
    ["trailing space on the trailer", realisticDump(BODY).replace("dump complete\n", "dump complete \n")],
    ["CRLF line endings", realisticDump(BODY).replace(/\n/g, "\r\n")],
    ["longer trailer text", realisticDump(BODY).replace("dump complete", "dump complete (partial)")],
    ["lower-case trailer", realisticDump(BODY).replace("PostgreSQL database dump complete", "postgresql database dump complete")],
    ["no header", realisticDump(BODY).replace("-- PostgreSQL database dump\n", "")],
    ["trailer only", "--\n-- PostgreSQL database dump complete\n--\n"],
  ]) {
    const dir = sandbox(); writeFileSync(join(dir, "dumpraw"), dump);
    const t = run(dir, ["take", "before", out(dir)]); assert.equal(t.code, 2, why); assert.match(t.err, /REFUSED: .*(trailer|header)/, `${why}: ${t.err}`);
  }
  // the same checks guard compare: a re-signed dump with a broken trailer is still refused
  for (const [why, k, content] of [
    ["dump.sql without trailer", "dump.sql", realisticDump(BODY).split("-- PostgreSQL database dump complete")[0]],
    ["raw.sql with SQL after the trailer", "raw.sql", realisticDump(BODY) + "DROP TABLE public.orgs;\n"],
    ["tables.txt malformed", "tables.txt", "public.orgs|4|zzz\n"],
  ]) { const dir = sandbox(); both(dir); forge(dir, "after", k, content); refusedCompare(dir, why); }
});

test("completion marker: missing, malformed, wrong label or not matching its files is refused", () => {
  for (const [why, act] of [
    ["marker missing", (d) => unlinkSync(join(out(d), "seeded.after.complete"))],
    ["file changed after capture", (d) => writeFileSync(join(out(d), "seeded.after.tables.txt"), TABLES.replace("|11|", "|12|"))],
    ["marker hash blank", (d) => { const m = join(out(d), "seeded.after.complete"); writeFileSync(m, readFileSync(m, "utf8").replace(/^tables .*$/m, "tables ")); }],
    ["marker for the other label", (d) => writeFileSync(join(out(d), "seeded.after.complete"), readFileSync(join(out(d), "seeded.before.complete")))],
    ["marker with an extra line", (d) => { const m = join(out(d), "seeded.after.complete"); writeFileSync(m, readFileSync(m, "utf8") + "note ok\n"); }],
  ]) { const dir = sandbox(); both(dir); act(dir); refusedCompare(dir, why); }
});

test("cmp and diff failures are ERRORs, not differences or sameness", () => {
  let dir = sandbox(); both(dir); fake(dir, "cmp", "exit 2");
  refusedCompare(dir, "cmp errors", /ERROR: cmp failed/);
  dir = sandbox(); both(dir); fake(dir, "cmp", "exit 1");
  refusedCompare(dir, "cmp claims different, hashes equal", /ERROR: cmp says different but hashes are equal/);
  dir = sandbox(); assert.equal(run(dir, ["take", "before", out(dir)]).code, 0); writeFileSync(join(dir, "data"), BODY + "x\n");
  assert.equal(run(dir, ["take", "after", out(dir)]).code, 0); fake(dir, "cmp", "exit 0");
  refusedCompare(dir, "cmp claims equal, hashes differ", /ERROR: cmp says equal but hashes differ/);
  dir = sandbox(); assert.equal(run(dir, ["take", "before", out(dir)]).code, 0); writeFileSync(join(dir, "data"), BODY + "x\n");
  assert.equal(run(dir, ["take", "after", out(dir)]).code, 0); fake(dir, "diff", "exit 2");
  refusedCompare(dir, "diff errors", /ERROR: diff failed/);
  assert.ok(!existsSync(join(out(dir), "seeded.diff")), "no diff published when diff failed");
  for (const only of ["raw.sql", "tables.txt", "dump.sql"]) {          // each diff's own status is checked
    const d = sandbox(); assert.equal(run(d, ["take", "before", out(d)]).code, 0); writeFileSync(join(d, "data"), BODY + "x\n");
    assert.equal(run(d, ["take", "after", out(d)]).code, 0);
    fake(d, "diff", `case "$*" in *seeded.before.${only}*) exit 2 ;; esac\nexec $REAL "$@"`);
    refusedCompare(d, `only the ${only} diff errors`, /ERROR: diff failed/);
    assert.ok(!existsSync(join(out(d), "seeded.diff")), `${only}: no diff published`);
  }
});

// ---------------- interrupted publication ----------------
test("interrupted during publication (TERM): exit 4, the already-moved files are taken back, evidence kept, lock released", () => {
  for (const after of [1, 2, 3]) {
    const dir = sandbox();
    // the fake mv lets `after` snapshot files into place, then signals the script, then completes that move
    fake(dir, "mv", `case "$2" in */out/seeded.*.*) n=$(cat "$d/mvcount" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "$d/mvcount"; [ "$n" = ${after + 1} ] && [ ! -f "$d/fired" ] && { : > "$d/fired"; kill -TERM $PPID; } ;; esac\nexec $REAL "$@"`);
    const t = run(dir, ["take", "before", out(dir)]);
    assert.equal(t.code, 4, `after ${after}: ${t.err}`); assert.match(t.err, /^INTERRUPTED$/m); assert.match(t.err, /INCOMPLETE: nothing published as seeded\.before/);
    const left = names(dir);
    assert.ok(!left.some((n) => /^seeded\.before\.(raw\.sql|dump\.sql|tables\.txt|complete)$/.test(n)), `after ${after}: ${left}`);
    const kept = left.find((n) => n.startsWith("seeded.before.FAILED-"));
    assert.ok(kept, "evidence kept"); assert.ok(readdirSync(join(out(dir), kept)).includes("raw.sql"), "moved files returned to the evidence");
    noLock(dir);
    unlinkSync(join(dir, "bin/mv")); assert.equal(run(dir, ["take", "after", out(dir)]).code, 0);
    refusedCompare(dir, `after ${after}: compare after an interrupted publication`);
  }
});

test("interrupted during capture (TERM while pg_dump runs): exit 4, nothing published", () => {
  const dir = sandbox(); writeFileSync(join(dir, "dumpterm"), "");
  const t = run(dir, ["take", "before", out(dir)]);
  assert.equal(t.code, 4, t.err); assert.ok(!names(dir).some((n) => n.startsWith("seeded.before.") && !n.includes("FAILED"))); noLock(dir);
});

test("killed during publication (KILL, no cleanup possible): the partial snapshot can never compare, and nothing is overwritten", () => {
  const dir = sandbox(); assert.equal(run(dir, ["take", "before", out(dir)]).code, 0);
  fake(dir, "mv", `case "$2" in */out/seeded.after.*) n=$(cat "$d/mvcount" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "$d/mvcount"; [ "$n" = 3 ] && kill -KILL $PPID ;; esac\nexec $REAL "$@"`);
  const t = run(dir, ["take", "after", out(dir)]);
  assert.equal(t.code, null, "the script was killed");
  unlinkSync(join(dir, "bin/mv"));
  const left = names(dir);
  assert.ok(left.includes("seeded.after.raw.sql") && !left.includes("seeded.after.complete"), `partial publication, no marker: ${left}`);
  refusedCompare(dir, "lock left by the killed run", /another take or compare holds/);
  assert.ok(existsSync(join(out(dir), ".seeded-snapshot.lock")), "a refused run never removes someone else's lock");
  unlinkSync(join(out(dir), ".seeded-snapshot.lock/owner")); rmdirSync(join(out(dir), ".seeded-snapshot.lock"));   // the operator, after inspection
  refusedCompare(dir, "partial snapshot without its marker");
  const again = run(dir, ["take", "after", out(dir)]);
  assert.equal(again.code, 2); assert.match(again.err, /already exists .*not overwritten/);
});

// ---------------- concurrent attempts ----------------
test("concurrent attempts: while one take runs, other takes and compares are refused and its lock is left alone", async () => {
  const dir = sandbox(); writeFileSync(join(dir, "dumpslow"), "");
  const first = spawn(SH, [S, "take", "before", out(dir)], { env: ENV(dir, {}) });
  let ferr = ""; first.stderr.on("data", (b) => (ferr += b));
  const done = new Promise((r) => first.on("exit", (code) => r(code)));
  for (let i = 0; i < 100 && !existsSync(join(out(dir), ".seeded-snapshot.lock/owner")); i++) await new Promise((r) => setTimeout(r, 20));
  assert.match(readFileSync(join(out(dir), ".seeded-snapshot.lock/owner"), "utf8"), /^\d+ \S+Z \S+\/out take before\n$/);
  for (const args of [["take", "before", out(dir)], ["take", "after", out(dir)], ["compare", out(dir)]]) {
    const r = run(dir, args); assert.equal(r.code, 2, args.join(" ")); assert.match(r.err, /another take or compare holds/, args.join(" "));
    assert.ok(existsSync(join(out(dir), ".seeded-snapshot.lock")), "the running take's lock is untouched");
  }
  assert.equal(await done, 0, ferr); noLock(dir);
  assert.deepEqual(names(dir), snapNames("before").sort(), "only the first take published; the refused ones left nothing");
  // a stale lock (no live owner) is not taken over either
  mkdirSync(join(out(dir), ".seeded-snapshot.lock"));
  const r = run(dir, ["take", "after", out(dir)]); assert.equal(r.code, 2); assert.ok(existsSync(join(out(dir), ".seeded-snapshot.lock")));
});

// ---------------- overwrite and arguments ----------------
test("snapshots are never overwritten (dangling symlinks included); bad arguments are refused", () => {
  const dir = sandbox(); assert.equal(run(dir, ["take", "before", out(dir)]).code, 0);
  const first = readFileSync(join(out(dir), "seeded.before.dump.sql"));
  const again = run(dir, ["take", "before", out(dir)]);
  assert.equal(again.code, 2); assert.match(again.err, /already exists .*not overwritten/);
  assert.deepEqual(readFileSync(join(out(dir), "seeded.before.dump.sql")), first);
  for (const k of SNAP) {
    const d = sandbox(); symlinkSync(join(d, "nowhere"), join(out(d), `seeded.after.${k}`));
    const r = run(d, ["take", "after", out(d)]); assert.equal(r.code, 2, k); assert.match(r.err, /already exists/, k);
    assert.equal(r.calls.length, 0, `${k}: refused before any connection`);
  }
  const d = sandbox(); symlinkSync(join(d, "nowhere"), join(out(d), "seeded.diff"));
  assert.equal(run(d, ["take", "before", out(d)]).code, 0); writeFileSync(join(d, "data"), BODY + "x\n"); assert.equal(run(d, ["take", "after", out(d)]).code, 0);
  const c = run(d, ["compare", out(d)]); assert.equal(c.code, 2); assert.match(c.err, /seeded\.diff already exists/);
  const link = join(dir, "link"); symlinkSync(out(dir), link);
  for (const args of [[], ["take"], ["take", "middle", out(dir)], ["take", "after"], ["take", "after", join(dir, "nope")], ["take", "after", link], ["compare"], ["compare", link], ["drop", out(dir)], ["take", "after", out(dir), "x"]]) {
    const r = run(dir, args); assert.equal(r.code, 2, JSON.stringify(args)); assert.match(r.err, /^REFUSED: /, JSON.stringify(args));
  }
});

test("the snapshot script itself: POSIX sh syntax, strict mode, one pg_dump and one psql call, deletes only its own temporaries", () => {
  assert.equal(spawnSync("sh", ["-n", S]).status, 0);
  const s = readFileSync(S, "utf8").replace(/^#.*$/gm, "");
  assert.match(s, /^set -u$/m);
  assert.equal((s.match(/^\s*pg_dump /gm) || []).length, 1); assert.equal((s.match(/^\s*psql /gm) || []).length, 1);
  assert.doesNotMatch(s, /--no-comments/);
  const rms = s.match(/\brm\b[^;\n]*/g) || [];
  assert.deepEqual(rms, ['rm -f "$LOCK/owner"', 'rm -f "$STAGE/.raw.rest" "$STAGE/.dump.rest"', 'rm -f "$STAGE/pg_dump.err" "$STAGE/psql.err"'], "no other removal");
  assert.doesNotMatch(s, /\brm -[a-z]*r/);
  assert.equal(readdirSync(resolve("docs/plans")).filter((f) => f.includes("seeded-snapshot")).length, 1);
});
