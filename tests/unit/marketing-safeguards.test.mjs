import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { claimer, WORKER_CAPS } from "../../supabase/functions/_shared/email-claim.ts";

const MIG = "supabase/migrations/20261231020000_marketing_design_safeguards.sql";
const RB = "supabase/rollback/20261231020000_marketing_design_safeguards_rollback.sql";
const fake = (answers) => { const calls = []; return { calls, rpc: async (fn, args) => { calls.push([fn, args]); return answers.shift(); } }; };

test("worker tells the database it can render designs", async () => {
  const f = fake([{ data: [], error: null }]);
  await claimer(f.rpc, 10)();
  assert.deepEqual(f.calls, [["email_claim", { p_limit: 10, p_caps: ["marketing_design_v1"] }]]);
  assert.deepEqual(WORKER_CAPS, ["marketing_design_v1"]);
});

test("before the migration (or after rollback) the worker falls back to today's call, once", async () => {
  const missing = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
  const f = fake([missing, { data: [1], error: null }, { data: [2], error: null }]);
  const claim = claimer(f.rpc, 10);
  assert.deepEqual((await claim()).data, [1]);
  assert.deepEqual((await claim()).data, [2]);
  assert.deepEqual(f.calls.map(([, a]) => a), [{ p_limit: 10, p_caps: WORKER_CAPS }, { p_limit: 10 }, { p_limit: 10 }]);
});

test("other database errors are reported, not retried without capabilities", async () => {
  const f = fake([{ data: null, error: { code: "42501", message: "permission denied" } }]);
  assert.equal((await claimer(f.rpc)()).error.code, "42501");
  assert.equal(f.calls.length, 1);
});

test("send-email uses the capability-aware claim", () => {
  const s = readFileSync("supabase/functions/send-email/index.ts", "utf8");
  assert.match(s, /import \{ claimer \} from "\.\.\/_shared\/email-claim\.ts";/);
  assert.match(s, /await claim\(\);/);
  assert.doesNotMatch(s, /db\.rpc\("email_claim"/);
});

test("database checks use the same wording and limits as the app", () => {
  const sql = readFileSync(MIG, "utf8"), app = readFileSync("src/app/admin/comms/actions.ts", "utf8");
  for (const msg of ["Designed newsletters must use the Marketing category and email channel only.", "The email design is invalid or too long.",
    "Marketing emails must include a postal address. Add the mailing address in Admin → Settings first."]) {
    assert.ok(sql.includes(msg), "sql: " + msg); assert.ok(app.includes(msg), "app: " + msg);
  }
  assert.match(sql, /length\(p_body\) > 19000/); assert.match(app, /body\.length > 19000/);
  const prefix = readFileSync("supabase/functions/_shared/marketing-design.ts", "utf8").match(/DESIGN_PREFIX = "([^"\\]+)\\n"/)[1];
  assert.ok(sql.includes(`'${prefix}' || chr(10)`), "same design marker");
});

test("migration changes functions only, saves old definitions, and has a rollback", () => {
  const sql = readFileSync(MIG, "utf8").replace(/--.*$/gm, "");
  assert.doesNotMatch(sql, /^\s*(begin|commit);/im);
  // No table or data changes when it runs: outside the function bodies, the only table touched is the new rollback table.
  const top = sql.replace(/\$\$[\s\S]*?\$\$/g, "$$$$");
  assert.deepEqual([...top.matchAll(/\b(?:alter|create)\s+table\s+(\S+)/gi)].map((m) => m[1]), ["public.rollback_marketing_safeguards", "public.rollback_marketing_safeguards"]);
  assert.deepEqual([...top.matchAll(/\b(?:insert\s+into|update|delete\s+from|truncate)\s+(\S+)/gi)].map((m) => m[1]), ["public.rollback_marketing_safeguards"]);
  assert.doesNotMatch(top, /\bdrop\s+table\b/i);
  assert.match(sql, /insert into public\.rollback_marketing_safeguards/);
  assert.match(sql, /grant execute on function public\.email_claim\(integer,text\[\]\) to service_role;/);
  assert.ok(existsSync(RB) && existsSync("tests/db/marketing-safeguards/run.sh"));
  assert.match(readFileSync(RB, "utf8"), /drop function public\.email_claim\(integer, text\[\]\);/);
});
