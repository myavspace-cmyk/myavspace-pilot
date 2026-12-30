import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, parseAction, actionCatalog } from "../../src/lib/agent-action-catalog.ts";
const id = "00000000-0000-4000-8000-000000000001";
test("only known actions and exact typed arguments are accepted", () => {
  assert.ok(parseAction("set_task_done",{ task: id, done: true }));
  for (const [name,args] of [["__proto__",{}],["agent_paid_entitled",{}],["set_task_done",{ task: id, done: "true" }],
    ["set_task_done",{ task: id, done: true, extra: 1 }],["set_task_done",{ task: "bad", done: true }]])
    assert.equal(parseAction(name,args),null);
  const a = parseAction("save_task",{ org: id, title: "Call vendor" });
  assert.equal(a.args.p_owner,null);
  assert.equal(a.review,false);
  assert.equal(parseAction("respond_offer",{ offer: id, accept: true }).review,true);
  assert.equal(actionCatalog().length,Object.keys(ACTIONS).length);
});
test("financial lines and dates are bounded and reviewed", () => {
  const a = { event: id, quote: null, title: "Quote", lines: [{ label: "Crew", qty: 2, rate: 100 }],
    tax: 0, valid: "2027-01-01", notes: "", send: true };
  assert.equal(parseAction("save_quote",a).review,true);
  assert.equal(parseAction("save_quote",{ ...a, valid: "2027-02-30" }),null);
  assert.equal(parseAction("save_quote",{ ...a, lines: [{ label: "Crew", qty: 1, rate: -2 }] }),null);
  assert.equal(parseAction("save_quote",{ ...a, lines: Array(9).fill(a.lines[0]) }),null);
});
