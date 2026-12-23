// Offline draft renderer/verifier. This file cannot activate a workflow.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const draftPin = "3e970c0dba4eee7b55d1b7e23f2bb00e83add29f";
const sha = /^[0-9a-f]{40}$/;
const branch = /^[A-Za-z0-9][A-Za-z0-9_./-]*$/;
const blob = (s) => createHash("sha1").update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest("hex");
function check(ok, message) { if (!ok) throw new Error(message); }
function replaceOnce(s, anchor, replacement) {
  check(s.split(anchor).length === 2, "Missing or repeated anchor: " + anchor);
  return s.replace(anchor, replacement);
}
export function render(draft, v, treeOf) {
  check(blob(draft) === draftPin && !draft.includes("\r"), "Unexpected draft bytes");
  check(/^[1-9][0-9]{0,9}$/.test(String(v.PR_NUMBER)), "Invalid PR number");
  for (const key of ["BASE_BRANCH", "HEAD_BRANCH"]) {
    const value = v[key];
    check(typeof value === "string" && branch.test(value) && !value.includes("..")
      && !value.includes("//") && !value.endsWith("/") && !value.endsWith(".")
      && !value.split("/").some(p => p.startsWith(".") || p.endsWith(".lock")), "Invalid " + key);
  }
  for (const key of ["REVIEWED_PARENT_SHA", "EXPECTED_PARENT", "EXPECTED_PARENT_TREE"])
    check(typeof v[key] === "string" && sha.test(v[key]), "Invalid " + key);
  check(v.REVIEWED_PARENT_SHA === v.EXPECTED_PARENT, "Reviewed parent mismatch");
  check(treeOf(v.EXPECTED_PARENT) === v.EXPECTED_PARENT_TREE, "Parent tree mismatch");
  let out = draft;
  for (const [anchor, value] of [
    ["format('{0}', github.event.pull_request.number) == '__SET_REVIEWED_PR_NUMBER__'",
      `format('{0}', github.event.pull_request.number) == '${v.PR_NUMBER}'`],
    ["github.event.pull_request.base.ref == '__SET_REVIEWED_BASE_BRANCH__'",
      `github.event.pull_request.base.ref == '${v.BASE_BRANCH}'`],
    ["github.head_ref == '__SET_REVIEWED_HEAD_BRANCH__'", `github.head_ref == '${v.HEAD_BRANCH}'`],
    ["github.event.before == '__SET_REVIEWED_PARENT_SHA__'", `github.event.before == '${v.REVIEWED_PARENT_SHA}'`],
    ["EXPECTED_PARENT: __SET_AT_ACTIVATION__", `EXPECTED_PARENT: ${v.EXPECTED_PARENT}`],
    ["EXPECTED_PARENT_TREE: __SET_AT_ACTIVATION__", `EXPECTED_PARENT_TREE: ${v.EXPECTED_PARENT_TREE}`],
  ]) out = replaceOnce(out, anchor, value);
  check(!out.includes("__SET_"), "Unresolved placeholder");
  return out;
}
export function verify(draft, activation, values, treeOf) {
  check(activation === render(draft, values, treeOf), "Activation differs from reviewed substitutions");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, draftPath, valuesPath, activationPath] = process.argv.slice(2);
  check(mode === "render" || mode === "verify", "Use render or verify");
  const draft = readFileSync(draftPath, "utf8");
  const values = JSON.parse(readFileSync(valuesPath, "utf8"));
  const treeOf = (commit) => execFileSync("git", ["rev-parse", "--verify", commit + "^{tree}"], { encoding: "utf8" }).trim();
  if (mode === "render") process.stdout.write(render(draft, values, treeOf));
  else { verify(draft, readFileSync(activationPath, "utf8"), values, treeOf); process.stdout.write("Verified draft substitutions only.\n"); }
}
