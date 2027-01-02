import { test } from "node:test";
import assert from "node:assert/strict";
import { TECHNICIAN_MENU, isTechnicianMenuItem, splitTechnicianItems } from "../../src/lib/technician-menu.ts";

test("the technician group includes exactly the seven menu links", () => {
  assert.deepEqual([...TECHNICIAN_MENU], ["/bulletin", "/tasks", "/classes", "/gigs", "/jobs", "/invoices", "/quiz"]);
  for (const href of TECHNICIAN_MENU) assert.ok(isTechnicianMenuItem(href));
  assert.ok(isTechnicianMenuItem("/quiz?tab=all"));
  assert.equal(isTechnicianMenuItem("/plans"), false);
});
test("group links at their first position without dropping other links", () => {
  const links = ["/", "/bulletin", "/messages", "/invoices", "/settings"].map(href => ({ href }));
  const { before, group, after } = splitTechnicianItems(links);
  assert.deepEqual(before, [links[0]]);
  assert.deepEqual(group, [links[1], links[3]]);
  assert.deepEqual(after, [links[2], links[4]]);
  assert.deepEqual(splitTechnicianItems([["/"], ["/quiz"]]).group, [["/quiz"]]);
});
