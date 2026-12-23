import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, verify } from "../../.github/workflow-drafts/activation-check.mjs";
const draft = readFileSync(".github/workflow-drafts/e2e.yml", "utf8");
const parent = "a".repeat(40), tree = "b".repeat(40);
const values = { PR_NUMBER: 90, BASE_BRANCH: "codex/base", HEAD_BRANCH: "codex/candidate",
  REVIEWED_PARENT_SHA: parent, EXPECTED_PARENT: parent, EXPECTED_PARENT_TREE: tree };
const treeOf = (sha) => sha === parent ? tree : "c".repeat(40);
test("keyed substitutions distinguish parent and tree", () => {
  const output = render(draft, values, treeOf);
  assert.ok(output.includes("EXPECTED_PARENT: " + parent));
  assert.ok(output.includes("EXPECTED_PARENT_TREE: " + tree));
  assert.ok(!output.includes("__SET_"));
  verify(draft, output, values, treeOf);
  assert.throws(() => verify(draft, output + "\n", values, treeOf));
});
test("refuses mismatched identities, invalid values and changed drafts", () => {
  for (const change of [
    { REVIEWED_PARENT_SHA: tree }, { EXPECTED_PARENT_TREE: parent },
    { EXPECTED_PARENT_TREE: "B".repeat(40) }, { EXPECTED_PARENT: "123" },
    { PR_NUMBER: 0 }, { PR_NUMBER: "1;exit" }, { BASE_BRANCH: "a..b" },
    { HEAD_BRANCH: "x' || true" }, { HEAD_BRANCH: "a//b" },
  ]) assert.throws(() => render(draft, { ...values, ...change }, treeOf));
  assert.throws(() => render(draft + "\n", values, treeOf));
  assert.throws(() => render(draft.replaceAll("\n", "\r\n"), values, treeOf));
});
