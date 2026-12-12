// Container image lock for the integration workflow. Three steps, all fail-closed:
//   check  <lock>                 lock complete and well-formed (runs BEFORE anything is pulled or started)
//   pull   <lock>                 pull every image BY DIGEST, verify the pulled content digest, then tag it with the name
//                                 the CLI looks for, so `supabase start` finds it locally and pulls nothing else
//   verify <lock> <project-id>    after start: every container of THIS project runs one of the locked image IDs
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const REQUIRED = { postgres: "17.11.0.006", kong: "2.8.1", gotrue: "v2.197.0", postgrest: "v16.5", "storage-api": "v1.84.19", realtime: "v2.147.1", "edge-runtime": "v1.77.8" };
const [mode, lockPath, project] = process.argv.slice(2);
const die = (m) => { console.error(m); process.exit(1); };
const docker = (...a) => execFileSync("docker", a, { encoding: "utf8" }).trim();

function readLock(p) {
  const rows = readFileSync(p, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.split(/\s+/));
  const seen = new Map();
  for (const r of rows) {
    if (r.length !== 3) die(`Malformed lock line: ${r.join(" ")}`);
    const [name, tag, digest] = r;
    if (!(name in REQUIRED)) die(`Unexpected image in lock: ${name}`);
    if (tag !== REQUIRED[name]) die(`Tag for ${name} must be ${REQUIRED[name]} (CLI 2.122.1), got ${tag}`);
    if (seen.has(name)) die(`Duplicate lock entry: ${name}`);
    if (!/^sha256:[0-9a-f]{64}$/.test(digest)) die(`Digest for ${name} is not reviewed (${digest}); refusing to continue`);
    seen.set(name, { name, tag, digest });
  }
  for (const n of Object.keys(REQUIRED)) if (!seen.has(n)) die(`Lock is missing ${n}`);
  return [...seen.values()];
}
const names = (e) => [`public.ecr.aws/supabase/${e.name}:${e.tag}`, `ghcr.io/supabase/${e.name}:${e.tag}`, `supabase/${e.name}:${e.tag}`];

const lock = readLock(lockPath ?? die("usage: image-lock.mjs check|pull|verify <lock> [project]"));
if (mode === "check") { console.log(`Image lock complete: ${lock.length} images`); process.exit(0); }
if (mode === "pull") {
  for (const e of lock) {
    const ref = `public.ecr.aws/supabase/${e.name}@${e.digest}`;
    docker("pull", "--quiet", ref);
    const got = JSON.parse(docker("image", "inspect", "--format", "{{json .RepoDigests}}", ref));
    if (!got.some((d) => d.endsWith(`@${e.digest}`))) die(`Pulled content for ${e.name} does not match ${e.digest}`);
    for (const n of names(e)) docker("tag", ref, n);
    const id = docker("image", "inspect", "--format", "{{.Id}}", ref);
    for (const n of names(e)) if (docker("image", "inspect", "--format", "{{.Id}}", n) !== id) die(`Tag ${n} does not point at the verified image`);
    console.log(`verified ${e.name}:${e.tag} ${e.digest}`);
  }
  process.exit(0);
}
if (mode === "verify") {
  if (!/^myav-int-\d+$/.test(project ?? "")) die("verify needs the project id myav-int-<run id>");
  const ok = new Set(lock.map((e) => docker("image", "inspect", "--format", "{{.Id}}", `public.ecr.aws/supabase/${e.name}@${e.digest}`)));
  const ids = docker("ps", "-aq", "--filter", `label=com.supabase.cli.project=${project}`).split("\n").filter(Boolean);
  if (!ids.length) die("No containers found for this project (label check failed)");
  let bad = 0;
  for (const c of ids) { const img = docker("inspect", "--format", "{{.Image}}", c); if (!ok.has(img)) { bad++; console.error(`Container ${c} runs an unverified image ${img}`); } }
  if (bad) process.exit(1);
  console.log(`All ${ids.length} containers run verified images`); process.exit(0);
}
die(`Unknown mode ${mode}`);
