// Company branding D4 revision 2: static checks of the migration and rollback drafts (findings 2-4 in #12 7862752114).
// These read the SQL text only; nothing is executed. Runtime evidence (applying the drafts to a throwaway copy, races,
// revoked members, rollback and re-apply) is docs/plans/company-branding.isolation-tests.sh, which needs separate
// authorization to run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const MIG = readFileSync("docs/plans/company-branding.migration-draft.sql", "utf8");
const RB = readFileSync("docs/plans/company-branding.rollback-draft.sql", "utf8");
const code = (s) => s.replace(/--[^\n]*/g, "");                      // statements only, comments removed
const M = code(MIG), R = code(RB);
const fnBlock = (name) => { const i = M.indexOf(`create or replace function public.${name}(`); const end = M.indexOf("$$;", M.indexOf("as $$", i) + 5); return M.slice(i, end + 3); };

test("no Supabase Storage anywhere: no bucket, no storage policies, no signed URLs (finding 2)", () => {
  assert.doesNotMatch(M, /insert into storage\.|create policy|alter policy|storage\.objects o where|createSignedUrl/i);
  assert.match(M, /PREFLIGHT: D4 revision 1 objects exist/, "refuses if the revision 1 bucket, policies or function were ever applied");
});

test("clients get no direct table access at all; only four functions, to signed-in users (finding 2)", () => {
  assert.match(M, /revoke all on public\.org_branding, public\.org_branding_switch from public, anon, authenticated, service_role;/);
  assert.doesNotMatch(M, /grant [^;]* on (table )?public\.org_branding/i, "no table or column grants");
  assert.match(M, /alter table public\.org_branding enable row level security;/);
  assert.match(M, /alter table public\.org_branding_switch enable row level security;/);
  const grant = M.match(/grant execute on function ([^;]+) to authenticated;/g);
  assert.equal(grant.length, 1);
  assert.deepEqual(grant[0].match(/public\.\w+/g).sort(), ["public.get_org_branding", "public.get_org_logo", "public.org_branding_available", "public.set_org_branding"]);
  assert.match(M, /revoke all on function public\.org_logo_check\(bytea\), public\.org_branding_on\(\), public\.org_branding_available\(\),\s+public\.get_org_branding\(uuid\), public\.get_org_logo\(uuid, bigint\), public\.set_org_branding\(uuid, bigint, text, text, bytea, boolean\)\s+from public, anon, authenticated, service_role;/);
  assert.match(M, /aclexplode\(coalesce\(c\.relacl, acldefault\('r', c\.relowner\)\)\) a\s+where c\.oid in \('public\.org_branding'::regclass, 'public\.org_branding_switch'::regclass\) and a\.grantee <> c\.relowner/, "post-check: nobody but the owner holds any privilege (MAINTAIN included)");
});

test("every read checks the database switch and current membership on each call; off by default (finding 2)", () => {
  for (const f of ["get_org_branding", "get_org_logo"]) {
    const b = fnBlock(f);
    assert.match(b, /language sql stable security definer set search_path = ''/, f);
    assert.match(b, /where b\.org_id = p_org and (b\.logo is not null and )?public\.org_branding_on\(\) and public\.is_member\(p_org\);/, f);
  }
  assert.doesNotMatch(fnBlock("get_org_branding"), /b\.logo[ ,]/, "settings never carry the bytes");
  assert.match(M, /enabled boolean not null default false/);
  assert.match(M, /insert into public\.org_branding_switch \(only_row, enabled\) values \(true, false\) on conflict \(only_row\) do nothing;/);
  assert.doesNotMatch(M, /set enabled = true/, "the migration never turns branding on (comments show the separate statement)");
  assert.match(MIG, /--\s+update public\.org_branding_switch set enabled = true, changed_at = now\(\) where only_row;/, "turning on is documented as a separate step");
  assert.match(M, /\(select enabled from public\.org_branding_switch where only_row\) is not false\s+then raise exception 'POSTCHECK/, "post-check: still off");
});

test("saves are serialised per company, re-checked under the lock, versioned, and never reuse a logo version (finding 3)", () => {
  const s = fnBlock("set_org_branding");
  assert.match(s, /security definer set search_path = ''/);
  const order = ["if not public.org_branding_on() then", "if not public.is_org_admin(p_org) then", "v_type := public.org_logo_check(p_logo)",
    "insert into public.org_branding (org_id, updated_by) values (p_org, auth.uid()) on conflict (org_id) do nothing;",
    "where b.org_id = p_org for update;", "if not public.org_branding_on() or not public.is_org_admin(p_org) then",
    "if v_version <> p_expected_version then", "update public.org_branding b set"];
  let at = -1;
  for (const step of order) { const i = s.indexOf(step, at + 1); assert.ok(i > at, `in order: ${step}`); at = i; }
  assert.match(s, /logo_version = b\.logo_version \+ case when v_clear or p_logo is not null then 1 else 0 end,/);
  assert.match(s, /version = b\.version \+ 1,/);
  assert.match(s, /if v_clear and p_logo is not null then raise exception 'Upload a new logo or remove the current one, not both\.'/);
  assert.match(s, /if p_expected_version is null or p_expected_version < 0 then raise/);
  assert.doesNotMatch(s, /delete |storage\./i, "replacing or clearing is one row update; there is nothing to delete or orphan");
  assert.match(M, /logo_version bigint not null default 0 check \(logo_version >= 0\)/);
  assert.match(M, /constraint org_branding_logo_pair check \(\(logo is null\) = \(logo_type is null\)\)/);
  assert.match(fnBlock("get_org_logo"), /case when b\.logo_version = p_known_version then null else b\.logo end/, "revalidation sends no bytes, after the same checks");
});

test("rollback: contains first, removes every way in, keeps the data, verifies, repeatable (finding 4)", () => {
  const off = R.indexOf("update public.org_branding_switch set enabled = false, changed_at = now() where only_row;");
  const firstDrop = R.indexOf("drop function");
  assert.ok(off > 0 && off < firstDrop, "switch off before anything is removed");
  for (const f of ["set_org_branding(uuid, bigint, text, text, bytea, boolean)", "get_org_logo(uuid, bigint)", "get_org_branding(uuid)", "org_branding_available()", "org_branding_on()"])
    assert.ok(R.includes(`drop function if exists public.${f};`), `idempotent drop: ${f}`);
  assert.match(R, /revoke all on public\.org_branding, public\.org_branding_switch from public, anon, authenticated, service_role;/);
  assert.match(R, /revoke all on function public\.org_logo_check\(bytea\) from public, anon, authenticated, service_role;/);
  assert.doesNotMatch(R, /drop table|truncate|delete from|drop function (if exists )?public\.org_logo_check/i, "branding data and its validation constraint are kept");
  assert.doesNotMatch(R, /storage\./, "nothing in Storage to clean up");
  assert.match(R, /raise exception 'POSTCHECK: a branding function is still present'/);
  assert.match(R, /raise exception 'POSTCHECK: a client role can still reach company branding'/);
  assert.match(R, /raise exception 'POSTCHECK: branding is not switched off'/);
  assert.match(R, /acldefault\('f', p\.proowner\)/, "a default (PUBLIC) function grant counts as access");
  assert.match(R, /is distinct from 'mavs:d4:rev2'/, "refuses anything but the revision 2 tables");
  assert.equal((R.match(/^begin;$/gm) || []).length, 1); assert.equal((R.match(/^commit;$/gm) || []).length, 1);
});

test("re-applying after rollback reuses the kept tables and data, with branding still off (finding 4)", () => {
  assert.match(M, /create table if not exists public\.org_branding \(/);
  assert.match(M, /create table if not exists public\.org_branding_switch \(/);
  assert.match(M, /comment on table public\.org_branding is 'mavs:d4:rev2';/);
  // a kept table must be exactly the revision 2 shape, and the functions must be absent (a rolled-back state)
  assert.match(M, /v_cols  text := 'org_id:uuid,primary_color:text,slogan:text,logo:bytea,logo_type:text,logo_version:bigint,version:bigint,updated_by:uuid,updated_at:timestamp with time zone';/);
  assert.match(M, /raise exception 'PREFLIGHT: org_branding \/ org_branding_switch exist but are not the D4 revision 2 tables'/);
  assert.match(M, /raise exception 'PREFLIGHT: already applied'/);
  // the column list in the shape check matches the table definition, in order
  const cols = [...M.slice(M.indexOf("create table if not exists public.org_branding ("), M.indexOf("constraint org_branding_logo_pair")).matchAll(/^\s{2}(\w+) /gm)].map((m) => m[1]);
  assert.deepEqual(cols, M.match(/v_cols  text := '([^']+)'/)[1].split(",").map((c) => c.split(":")[0]));
  // the rollback drops exactly what the migration's "already applied" check looks for
  for (const f of ["set_org_branding(uuid,bigint,text,text,bytea,boolean)", "get_org_branding(uuid)", "get_org_logo(uuid,bigint)", "org_branding_on()", "org_branding_available()"])
    assert.ok(M.includes(`to_regprocedure('public.${f}') is not null`), f);
  assert.equal((M.match(/^begin;$/gm) || []).length, 1); assert.equal((M.match(/^commit;$/gm) || []).length, 1);
});

test("every function: fixed empty search path; only the readers and the saver run as owner", () => {
  const fns = [...M.matchAll(/create or replace function public\.(\w+)\([^)]*\)[\s\S]*?(?= as \$)/g)];
  assert.equal(fns.length, 6);
  for (const [txt, name] of fns) {
    assert.match(txt, /set search_path = ''/, name);
    assert.equal(/security definer/.test(txt), name !== "org_logo_check", `${name} definer`);
  }
});
