// Pull the 7 locked Supabase images from this repository's own GHCR mirror BY THE SAME PINNED DIGESTS, and verify the
// running containers use them. Same rules as image-lock.mjs (which still validates the lock), with the mirror as source:
//   pull   <lock> <mirror>               pull <mirror>/<name>@<digest>, verify the pulled content digest, then tag it with
//                                        the names the CLI looks for, so `supabase start` pulls nothing else
//   verify <lock> <project-id> <mirror>  after start: exactly this project's containers, all on those verified image IDs
// <mirror> must be ghcr.io/myavspace-cmyk/supabase-mirror (filled by .github/workflows/supabase-image-mirror.yml, which
// copied each image by digest with digests preserved and verified them).
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const REQUIRED = { postgres: "17.12.0.002", kong: "2.8.1", gotrue: "v2.197.0", postgrest: "v16.5", "storage-api": "v1.84.19", realtime: "v2.147.1", "edge-runtime": "v1.77.8" };
const MIRROR = "ghcr.io/myavspace-cmyk/supabase-mirror";
const [mode, lockPath, a3, a4] = process.argv.slice(2);
const die = (m) => { console.error(m); process.exit(1); };
const docker = (...a) => execFileSync("docker", a, { encoding: "utf8" }).trim();

function readLock(p) {
  const rows = readFileSync(p, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.split(/\s+/));
  const seen = new Map();
  for (const r of rows) {
    if (r.length !== 3) die(`Malformed lock line: ${r.join(" ")}`);
    const [name, tag, digest] = r;
    if (!Object.hasOwn(REQUIRED, name)) die(`Unexpected image in lock: ${name}`);
    if (tag !== REQUIRED[name]) die(`Tag for ${name} must be ${REQUIRED[name]} (CLI 2.122.1), got ${tag}`);
    if (seen.has(name)) die(`Duplicate lock entry: ${name}`);
    if (!/^sha256:[0-9a-f]{64}$/.test(digest)) die(`Digest for ${name} is not reviewed (${digest}); refusing to continue`);
    seen.set(name, { name, tag, digest });
  }
  for (const n of Object.keys(REQUIRED)) if (!seen.has(n)) die(`Lock is missing ${n}`);
  return [...seen.values()];
}
const names = (e) => [`public.ecr.aws/supabase/${e.name}:${e.tag}`, `ghcr.io/supabase/${e.name}:${e.tag}`, `supabase/${e.name}:${e.tag}`];
const lock = readLock(lockPath ?? die("usage: image-mirror.mjs pull <lock> <mirror> | verify <lock> <project> <mirror>"));
const mirror = mode === "pull" ? a3 : a4;
if (mirror !== MIRROR) die(`Mirror must be ${MIRROR}, got ${mirror}`);

if (mode === "pull") {
  for (const e of lock) {
    const ref = `${MIRROR}/${e.name}@${e.digest}`;
    docker("pull", "--quiet", ref);
    const got = JSON.parse(docker("image", "inspect", "--format", "{{json .RepoDigests}}", ref));
    if (!got.some((d) => d === `${MIRROR}/${e.name}@${e.digest}`)) die(`Pulled content for ${e.name} does not match ${e.digest}`);
    for (const n of names(e)) docker("tag", ref, n);
    const id = docker("image", "inspect", "--format", "{{.Id}}", ref);
    for (const n of names(e)) if (docker("image", "inspect", "--format", "{{.Id}}", n) !== id) die(`Tag ${n} does not point at the verified image`);
    console.log(`verified ${e.name}:${e.tag} ${e.digest} (from the mirror)`);
  }
  process.exit(0);
}
if (mode === "verify") {
  const project = a3;
  if (!/^myav-int-\d+$/.test(project ?? "")) die("verify needs the project id myav-int-<run id>");
  const expected = ["db", "kong", "auth", "rest", "realtime", "storage"].map((s) => `supabase_${s}_${project}`).sort();
  const ok = new Set(lock.map((e) => docker("image", "inspect", "--format", "{{.Id}}", `${MIRROR}/${e.name}@${e.digest}`)));
  const rows = docker("ps", "-a", "--filter", `label=com.supabase.cli.project=${project}`, "--format", "{{.ID}} {{.Names}}").split("\n").filter(Boolean).map((l) => l.split(" "));
  const got = rows.map((r) => r[1]).sort();
  if (JSON.stringify(got) !== JSON.stringify(expected)) die(`Container set differs. Expected ${expected.join(", ")}; got ${got.join(", ") || "none"}`);
  const all = docker("ps", "-a", "--format", "{{.Names}}").split("\n").filter((n) => n.startsWith("supabase_"));
  if (all.length !== got.length) die(`Supabase containers outside this run's label: ${all.filter((n) => !got.includes(n)).join(", ")}`);
  for (const [id, name] of rows) {
    if (docker("inspect", "--format", '{{index .Config.Labels "com.supabase.cli.project"}}', id) !== project) die(`Wrong project label on ${name}`);
    const img = docker("inspect", "--format", "{{.Image}}", id); if (!ok.has(img)) die(`Container ${name} runs an unverified image ${img}`);
  }
  console.log(`Exactly the ${rows.length} expected containers, all on verified images (mirror, same digests)`); process.exit(0);
}
die(`Unknown mode ${mode}`);
