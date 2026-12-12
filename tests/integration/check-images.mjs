// Compares the digests of the images this run's stack is using with the reviewed lock file. Fails on any mismatch,
// on an image not in the lock, or while the lock still says PENDING. Only looks at containers of the given project.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const [lockPath, project] = process.argv.slice(2);
if (!lockPath || !/^myav-int-\d+$/.test(project ?? "")) { console.error("usage: check-images.mjs <lock> myav-int-<run id>"); process.exit(2); }
const lock = readFileSync(lockPath, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
if (lock.includes("PENDING")) { console.error("Image lock not reviewed yet (PENDING)."); process.exit(1); }
const ok = new Set(lock.filter((l) => /^[a-z0-9./_-]+@sha256:[0-9a-f]{64}$/.test(l)));
const ids = execFileSync("docker", ["ps", "-q", "--filter", `label=com.supabase.cli.project=${project}`], { encoding: "utf8" }).split("\n").filter(Boolean);
if (!ids.length) { console.error("No containers found for this project."); process.exit(1); }
let bad = 0;
for (const id of ids) {
  const image = execFileSync("docker", ["inspect", "--format", "{{.Image}}", id], { encoding: "utf8" }).trim();
  const digests = JSON.parse(execFileSync("docker", ["image", "inspect", "--format", "{{json .RepoDigests}}", image], { encoding: "utf8" }));
  const hit = digests.find((d) => ok.has(d.replace(/^(docker\.io|public\.ecr\.aws|ghcr\.io)\//, "")) || ok.has(d));
  if (!hit) { bad++; console.error(`Unreviewed image digest: ${digests.join(", ") || image}`); }
}
process.exit(bad ? 1 : 0);
