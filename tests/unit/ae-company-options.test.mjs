import { test } from "node:test";
import assert from "node:assert/strict";
import { companyOptions, matchesCompany } from "../../src/lib/ae-company-options.ts";

const clients = [
  { id: "1", name: "Person One", email: "one@example.test", category: "production" },
  { id: "2", name: "Person Two", email: "two@example.test", category: "production" },
  { id: "3", name: "Person Three", email: "three@example.test", category: "labor" },
  { id: "4", name: "Person Four", email: "four@example.test", category: "planner" },
  { id: "5", name: "Person Five", email: "five@example.test", category: "freelancer" },
];
const links = [
  { user_id: "1", org_id: "a", org_name: " North AV ", org_kind: "production" },
  { user_id: "2", org_id: "a", org_name: " North AV ", org_kind: "production" },
  { user_id: "3", org_id: "b", org_name: "Crew Co", org_kind: "labor" },
  { user_id: "4", org_id: "c", org_name: "Wrong kind", org_kind: "labor" },
  { user_id: "5", org_id: "d", org_name: "Other", org_kind: "freelancer" },
];

test("only company names for eligible types with matching organization links", () => {
  const options = companyOptions(clients, links);
  assert.deepEqual(options.map(o => o.name), ["Crew Co", "North AV"]);
  assert.equal(options[0].clientId, "3");
  assert.equal(options[1].clientId, null);
  assert.equal(companyOptions(clients, []).length, 0);
});
test("search supports company names and existing account search without exposing them in labels", () => {
  const [crew, north] = companyOptions(clients, links);
  assert.equal(matchesCompany(north, "north", "production"), true);
  assert.equal(matchesCompany(north, "two@example", "all"), true);
  assert.equal(matchesCompany(crew, "crew", "planner"), false);
});
test("duplicate records do not create ambiguous assignments", () => {
  const options = companyOptions([clients[2], clients[2]], links);
  assert.equal(options[0].clientId, "3");
});
