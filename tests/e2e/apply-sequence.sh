#!/bin/sh
# check validates every input before any hold, CLI startup or database operation.
# hold/apply/restore are for an isolated disposable checkout only.
set -eu
exec node --input-type=module - "$@" <<'JS'
import { existsSync, readFileSync, realpathSync, renameSync, mkdirSync, rmdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const [mode, file] = process.argv.slice(2);
function requireCheck(ok, message) { if (!ok) throw Error(message); }
requireCheck(["check", "hold", "apply", "restore"].includes(mode), "Unknown sequence operation");
const sequence = readFileSync(file);
requireCheck(createHash("sha256").update(sequence).digest("hex") ===
  "642519a424dfa6844d7c287f4212d7bbbe95d20cbcf8be1a1e2a31640fcbd468", "Release order changed");
const steps = sequence.toString().split("\n").filter(line => line && !line.startsWith("#")).map(line => line.split(" + "));
const [migration] = steps[0];
const pins = [
  "ccb4e80da0c0d57724422ec9a1f6c9aff7b1d722",
  "70dbcc92e590fdd4180ba558169d278ee9c163eb",
  "2aac9574feb3fb88079f17fae25407b2a172876d",
  "00da228620f81b73b01d6c6544495363baf5af35", // D4 revision 3 (#87 3f6ce360)
  "28c2fd76e30b134f000da854f9984cb5d105ef05", // D5 pilot mapping
  "e9dc929a9e36cba07ca0d733c5aec0a94c7e5cbf", // D5 foundation
];
const id = process.env.GITHUB_RUN_ID;
if (mode !== "check") requireCheck(/^\d+$/.test(id), "Invalid run ID");
const dir = resolve(".v1-held-" + id);
const held = join(dir, "D1.sql");
const source = mode === "apply" || mode === "restore" ? held : migration;
function read(path, pin) {
  requireCheck(realpathSync(path) === resolve(path), "Unexpected link " + path);
  const bytes = readFileSync(path);
  const hash = createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
  requireCheck(hash === pin, "Migration drift " + path);
  return bytes.toString();
}
if (mode === "restore") {
  read(held, pins[0]);
  requireCheck(!existsSync(migration), "D1 destination occupied");
  renameSync(held, migration);
  rmdirSync(dir);
} else {
  const sql = new Map();
  const missing = [];
  steps.flat().forEach((path, i) => {
    if (!pins[i]) missing.push(path);
    else sql.set(path, read(i === 0 ? source : path, pins[i]));
  });
  requireCheck(!missing.length, "Missing approved D5 pins: " + missing.join(", "));
  if (mode === "hold") {
    mkdirSync(dir, { mode: 0o700 });
    renameSync(migration, held);
  }
  if (mode === "apply") {
    const url = process.env.INT_DB_URL ?? "";
    requireCheck(/^postgres(?:ql)?:\/\/postgres:[a-zA-Z0-9._~-]+@127\.0\.0\.1:54322\/postgres$/.test(url),
      "Expected disposable CLI loopback database");
    const args = ["-X", "-q", "-v", "ON_ERROR_STOP=1", url];
    const version = execFileSync("psql", [...args, "-Atc", "SHOW server_version_num"], { encoding: "utf8" });
    requireCheck(version.trim() === "170012", "Server version mismatch");
    for (const step of steps) {
      const input = step.map(path => sql.get(path)).join("\n");
      const transaction = /^begin;$/im.test(input) ? [] : ["--single-transaction"];
      execFileSync("psql", [...args, ...transaction, "-f", "-"], { input });
      console.log("Applied", step.join(" + "));
    }
  }
}
JS
