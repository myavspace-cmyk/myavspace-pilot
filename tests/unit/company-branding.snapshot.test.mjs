// Company branding D4: the "seeded" snapshot script (MAVS-V1-D4-HARNESS-003), offline. The real
// docs/plans/company-branding.seeded-snapshot.sh runs with fake `pg_dump` and `psql` first on PATH. They record every call
// and the environment they see, and answer from files this test controls. The fake pg_dump writes a NEW random \restrict
// key on every call, as pg_dump 16.10+/17.6+ does when no key is given. No database is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, chmodSync, symlinkSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const S = resolve("docs/plans/company-branding.seeded-snapshot.sh");
const DUMP = `#!/bin/sh
d=\${FAKE_DIR:?}
{ printf 'CALL pg_dump'; for a in "$@"; do printf ' [%s]' "$a"; done; echo; env | grep -E '^(PG|PSQLRC=)' | sed 's/^/ENV /'; } >> "$d/log"
[ -f "$d/dumpfail" ] && { echo "pg_dump: error: connection failed" >&2; exit 1; }
k=$(od -An -N8 -tx1 /dev/urandom | tr -d ' \\n')
printf '\\\\restrict %s\\n\\n' "$k"; cat "$d/data"; printf '\\n\\\\unrestrict %s\\n' "$k"
`;
const PSQL = `#!/bin/sh
d=\${FAKE_DIR:?}
{ printf 'CALL psql'; for a in "$@"; do printf ' [%s]' "$a"; done; echo; env | grep -E '^(PG|PSQLRC=)' | sed 's/^/ENV /'; } >> "$d/log"
cat > "$d/stdin"; cat "$d/tables"
`;
function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), "d4s-"));
  mkdirSync(join(dir, "bin")); mkdirSync(join(dir, "out"));
  writeFileSync(join(dir, "bin/pg_dump"), DUMP); writeFileSync(join(dir, "bin/psql"), PSQL);
  chmodSync(join(dir, "bin/pg_dump"), 0o755); chmodSync(join(dir, "bin/psql"), 0o755);
  writeFileSync(join(dir, "data"), "CREATE TABLE public.orgs (id uuid);\nCOPY public.orgs (id) FROM stdin;\na000\n\\.\n");
  writeFileSync(join(dir, "tables"), "public.orgs|4|0123abcd\npublic.memberships|11|4567ef01\n");
  return dir;
}
const run = (dir, args, extra = {}) => {
  const r = spawnSync("sh", [S, ...args], { env: { PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_DIR: dir, HOME: dir, PGHOST: "db.example.com", PGPORT: "5432", PGDATABASE: "postgres", PGSERVICE: "prod", PSQLRC: "/x", ...extra }, encoding: "utf8" });
  const log = existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8") : "";
  return { code: r.status, out: r.stdout, err: r.stderr, log, calls: log.split("\n").filter((l) => l.startsWith("CALL")) };
};
const out = (dir) => join(dir, "out");

test("an unchanged database compares UNCHANGED even though pg_dump writes a random \\restrict key each time", () => {
  const dir = sandbox();
  assert.equal(run(dir, ["take", "before", out(dir)]).code, 0);
  assert.equal(run(dir, ["take", "after", out(dir)]).code, 0);
  const b = readFileSync(join(out(dir), "seeded.before.dump.sql"), "utf8");
  assert.match(b, /^\\restrict \(normalised\)$/m); assert.match(b, /^\\unrestrict \(normalised\)$/m);
  const c = run(dir, ["compare", out(dir)]);
  assert.equal(c.code, 0, c.out + c.err); assert.match(c.out, /^SEEDED: UNCHANGED$/m);
  assert.match(c.out, /^SAME {4}dump\.sql [0-9a-f]{64}$/m); assert.match(c.out, /^SAME {4}tables\.txt [0-9a-f]{64}$/m);
  assert.ok(!existsSync(join(out(dir), "seeded.diff")));
});

test("a changed row or table is CHANGED (exit 1); both snapshots are kept and the difference is written out", () => {
  for (const [why, change] of [
    ["dump differs", (dir) => writeFileSync(join(dir, "data"), "CREATE TABLE public.orgs (id uuid);\nCOPY public.orgs (id) FROM stdin;\na000\nb111\n\\.\n")],
    ["table rows differ", (dir) => writeFileSync(join(dir, "tables"), "public.orgs|5|9999abcd\npublic.memberships|11|4567ef01\n")],
  ]) {
    const dir = sandbox();
    run(dir, ["take", "before", out(dir)]); change(dir); run(dir, ["take", "after", out(dir)]);
    const c = run(dir, ["compare", out(dir)]);
    assert.equal(c.code, 1, why); assert.match(c.out, /^SEEDED: CHANGED \(both snapshots kept; differences in .*seeded\.diff\)$/m, why);
    assert.match(c.out, /^DIFFERS /m, why);
    for (const f of ["seeded.before.dump.sql", "seeded.after.dump.sql", "seeded.before.tables.txt", "seeded.after.tables.txt", "seeded.diff"]) assert.ok(existsSync(join(out(dir), f)), `${why}: ${f} kept`);
    const diff = readFileSync(join(out(dir), "seeded.diff"), "utf8");
    assert.match(diff, why === "dump differs" ? /^\+b111$/m : /^\+public\.orgs\|5\|9999abcd$/m, why);
    assert.doesNotMatch(diff, /restrict [0-9a-f]{16}/, "the random key is never what differs");
  }
});

test("every call: the fixed database through the local socket, read-only sessions, environment cleared, fixed restrict key", () => {
  const dir = sandbox(); run(dir, ["take", "before", out(dir)]);
  const r = run(dir, ["take", "after", out(dir)]);
  assert.equal(r.code, 0);
  const all = readFileSync(join(dir, "log"), "utf8").split("\n");
  const calls = all.filter((l) => l.startsWith("CALL"));
  assert.equal(calls.length, 4);
  for (const c of calls) {
    assert.match(c, / \[-h\] \[\/tmp\] \[-p\] \[5499\] \[-U\] \[postgres\] \[-d\] \[seeded\]/);
    assert.doesNotMatch(c, /example\.com|5432|\[postgres\] \[-d\] \[postgres\]/);
  }
  for (const c of calls.filter((l) => l.startsWith("CALL pg_dump"))) assert.match(c, / \[--no-comments\] \[--restrict-key=mavsd4seededsnapshot\]$/);
  for (const c of calls.filter((l) => l.startsWith("CALL psql"))) assert.match(c, /^CALL psql \[-X\] /);
  const envs = all.filter((l) => l.startsWith("ENV "));
  assert.deepEqual([...new Set(envs.map((l) => l.replace(/=.*/, "")))].sort(), ["ENV PGCONNECT_TIMEOUT", "ENV PGOPTIONS"]);
  for (const l of envs.filter((l) => l.startsWith("ENV PGOPTIONS"))) assert.equal(l, "ENV PGOPTIONS=-c default_transaction_read_only=on");
  const sql = readFileSync(join(dir, "stdin"), "utf8");
  assert.match(sql, /^\\gexec$/m); assert.doesNotMatch(sql, /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke)\b/i);
  assert.match(sql, /order by t::text/); assert.match(sql, /order by n\.nspname, c\.relname/);
});

test("snapshots are never overwritten; bad arguments, missing files and dump failures are refused (exit 2)", () => {
  const dir = sandbox();
  assert.equal(run(dir, ["take", "before", out(dir)]).code, 0);
  const first = readFileSync(join(out(dir), "seeded.before.dump.sql"), "utf8");
  writeFileSync(join(dir, "data"), "CHANGED\n");
  const again = run(dir, ["take", "before", out(dir)]);
  assert.equal(again.code, 2); assert.match(again.err, /already exists .*not overwritten/);
  assert.equal(readFileSync(join(out(dir), "seeded.before.dump.sql"), "utf8"), first, "the first snapshot is untouched");
  assert.equal(run(dir, ["compare", out(dir)]).code, 2, "compare without an after snapshot");
  const link = join(dir, "link"); symlinkSync(out(dir), link);
  for (const args of [[], ["take"], ["take", "middle", out(dir)], ["take", "after"], ["take", "after", join(dir, "nope")], ["take", "after", link], ["compare"], ["compare", link], ["drop", out(dir)], ["take", "after", out(dir), "x"]]) {
    const r = run(dir, args); assert.equal(r.code, 2, JSON.stringify(args)); assert.match(r.err, /^REFUSED: /, JSON.stringify(args));
  }
  const f = sandbox(); writeFileSync(join(f, "dumpfail"), "");
  const r = run(f, ["take", "before", out(f)]);
  assert.equal(r.code, 2); assert.match(r.err, /pg_dump failed/);
  assert.ok(!existsSync(join(out(f), "seeded.before.dump.sql")), "no partial snapshot is presented as complete");
});

test("the snapshot script itself: POSIX sh syntax, strict mode, one dump and one psql call site, no deletion of snapshots", () => {
  assert.equal(spawnSync("sh", ["-n", S]).status, 0);
  const s = readFileSync(S, "utf8").replace(/^#.*$/gm, "");
  assert.match(s, /^set -u$/m);
  assert.equal((s.match(/\bpg_dump\b/g) || []).length, 2, "pg_dump: one call and one error message");
  assert.equal((s.match(/^\s*psql /gm) || []).length, 1);
  assert.doesNotMatch(s, /rm -[a-z]*r|rm -f "\$out|rm -f "\$t"|rm -f "\$d"(?!\.part)/, "only the .part temporary is ever removed");
  assert.equal(readdirSync(resolve("docs/plans")).filter((f) => f.includes("seeded-snapshot")).length, 1);
});
