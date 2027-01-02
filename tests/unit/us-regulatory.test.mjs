import { test } from "node:test";
import assert from "node:assert/strict";
import { registerUrl, validDocument, BRIEF_PREFIX, TOPICS } from "../../src/lib/us-regulatory.ts";

test("search uses a bounded seven-day publication window", () => {
  const u = new URL(registerUrl("independent contractor", new Date("2027-01-04T13:00:00Z")));
  assert.equal(u.searchParams.get("conditions[publication_date][gte]"), "2026-12-28");
  assert.equal(u.searchParams.get("conditions[publication_date][lte]"), "2027-01-04");
  assert.equal(u.searchParams.get("conditions[term]"), "independent contractor");
  assert.equal(u.hostname, "www.federalregister.gov");
});
test("only valid Federal Register document links are displayed", () => {
  const d = { document_number: "123", title: "Rule", type: "Rule", publication_date: "2027-01-04",
    html_url: "https://www.federalregister.gov/documents/2027/01/04/123/example" };
  assert.ok(validDocument(d));
  assert.equal(validDocument({ ...d, html_url: "https://example.com/documents/123" }), false);
  assert.equal(validDocument({ ...d, html_url: "javascript:alert(1)" }), false);
  assert.equal(validDocument({ ...d, publication_date: "unknown" }), false);
  assert.equal(validDocument(null), false);
});
test("editorial prefix and topics are available", () => {
  assert.equal(BRIEF_PREFIX, "U.S. Regulatory | ");
  assert.equal(new Set(TOPICS.map(t => t.id)).size, TOPICS.length);
  assert.ok(TOPICS.every(t => t.review && t.term));
});
