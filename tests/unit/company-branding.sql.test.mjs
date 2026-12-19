// Company branding D4 revision 3: static checks of the migration and rollback drafts. These read the SQL text only;
// nothing is executed. Runtime evidence (applying the drafts to a throwaway copy, direct RPC payloads, races, revoked
// members, rollback and re-apply) is docs/plans/company-branding.isolation-tests.sh, which needs separate
// authorization to run. The stored-form constraint itself is checked in company-branding.media.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const MIG = readFileSync("docs/plans/company-branding.migration-draft.sql", "utf8");
const RB = readFileSync("docs/plans/company-branding.rollback-draft.sql", "utf8");
const code = (s) => s.replace(/--[^\n]*/g, "");                      // statements only, comments removed
const M = code(MIG), R = code(RB);
const fnBlock = (name) => { const i = M.indexOf(`create or replace function public.${name}(`); assert.ok(i >= 0, name); const end = M.indexOf("$$;", M.indexOf("as $$", i) + 5); return M.slice(i, end + 3); };
const SET_SIG = "set_org_branding(uuid, bigint, text, text, bytea, integer, integer, boolean)";

test("no image file can be published through the database: the only writer takes pixels plus their size", () => {
  const s = fnBlock("set_org_branding");
  assert.match(s, /^create or replace function public\.set_org_branding\(p_org uuid, p_expected_version bigint, p_color text, p_slogan text,\s+p_logo_rgba bytea default null, p_logo_width integer default null,\s+p_logo_height integer default null, p_clear_logo boolean default false\)/);
  assert.equal((M.match(/create or replace function/g) || []).length, 5, "readers, switch helpers and one writer; no validator");
  const withBytes = [...M.matchAll(/create or replace function public\.(\w+)\(([^)]*)\)/g)].filter((m) => /\bbytea\b/.test(m[2])).map((m) => m[1]);
  assert.deepEqual(withBytes, ["set_org_branding"], "no other function takes bytes");
  assert.match(s, /raise exception 'Logo: give width and height \(1 to 256\) and exactly width x height x 4 bytes of RGBA pixels\.'/);
  // any partial combination (bytes without a size, a size without bytes) is refused, as is clearing and sending at once
  assert.match(s, /v_logo boolean := p_logo_rgba is not null or p_logo_width is not null or p_logo_height is not null;/);
  assert.match(s, /if v_clear and v_logo then raise exception/);
  // the table's own constraint catches any other write by any role
  assert.match(M, /constraint org_branding_logo_pixels check \(coalesce\(/);
  assert.match(M, /\(select count\(\*\) from pg_proc where pronamespace = 'public'::regnamespace and proname in \('set_org_branding', 'org_logo_check'\)\) <> 1/, "post-check: exactly one writer, no file validator");
  assert.match(M, /PREFLIGHT: D4 revision 1 or 2 objects exist/);
});

test("no Supabase Storage anywhere: no bucket, no storage policies, no signed URLs", () => {
  assert.doesNotMatch(M, /insert into storage\.|create policy|alter policy|createSignedUrl/i);
  assert.match(M, /exists \(select 1 from storage\.buckets where id = 'org-logos'\)/, "refuses if the revision 1 bucket exists");
});

test("clients get no direct table access at all; only four functions, to signed-in users", () => {
  assert.match(M, /revoke all on public\.org_branding, public\.org_branding_switch from public, anon, authenticated, service_role;/);
  assert.doesNotMatch(M, /grant [^;]* on (table )?public\.org_branding/i, "no table or column grants");
  assert.match(M, /alter table public\.org_branding enable row level security;/);
  assert.match(M, /alter table public\.org_branding_switch enable row level security;/);
  const grant = M.match(/grant execute on function ([^;]+) to authenticated;/g);
  assert.equal(grant.length, 1);
  assert.deepEqual(grant[0].match(/public\.\w+/g).sort(), ["public.get_org_branding", "public.get_org_logo", "public.org_branding_available", "public.set_org_branding"]);
  assert.ok(M.includes(`public.${SET_SIG}\n  from public, anon, authenticated, service_role;`), "everything revoked first");
  assert.match(M, /aclexplode\(coalesce\(c\.relacl, acldefault\('r', c\.relowner\)\)\) a\s+where c\.oid in \('public\.org_branding'::regclass, 'public\.org_branding_switch'::regclass\) and a\.grantee <> c\.relowner/, "post-check: nobody but the owner holds any privilege (MAINTAIN included)");
});

test("tenant isolation and revocation: every read checks the database switch and current membership on each call", () => {
  for (const f of ["get_org_branding", "get_org_logo"]) {
    const b = fnBlock(f);
    assert.match(b, /language sql stable security definer set search_path = ''/, f);
    assert.match(b, /where b\.org_id = p_org and (b\.logo_rgba is not null and )?public\.org_branding_on\(\) and public\.is_member\(p_org\);/, f);
  }
  const gb = fnBlock("get_org_branding");
  assert.match(gb, /returns table \(org_id uuid, primary_color text, slogan text, has_logo boolean, logo_version bigint, version bigint\)/, "settings never carry the pixels");
  assert.match(gb, /select b\.org_id, b\.primary_color, b\.slogan, b\.logo_rgba is not null, b\.logo_version, b\.version/);
  assert.match(fnBlock("get_org_logo"), /case when b\.logo_version = p_known_version then null else b\.logo_rgba end/, "revalidation sends no pixels, after the same checks");
  assert.match(M, /enabled boolean not null default false/);
  assert.match(M, /insert into public\.org_branding_switch \(only_row, enabled\) values \(true, false\) on conflict \(only_row\) do nothing;/);
  assert.doesNotMatch(M, /set enabled = true/, "the migration never turns branding on (comments show the separate statement)");
  assert.match(MIG, /--\s+update public\.org_branding_switch set enabled = true, changed_at = now\(\) where only_row;/);
  assert.match(M, /\(select enabled from public\.org_branding_switch where only_row\) is not false\s+then raise exception 'POSTCHECK/, "post-check: still off");
});

test("serialised updates: locked per company, re-checked under the lock, versioned, logo versions never reused", () => {
  const s = fnBlock("set_org_branding");
  assert.match(s, /security definer set search_path = ''/);
  const order = ["if not public.org_branding_on() then", "if not public.is_org_admin(p_org) then", "Logo: give width and height",
    "insert into public.org_branding (org_id, updated_by) values (p_org, auth.uid()) on conflict (org_id) do nothing;",
    "where b.org_id = p_org for update;", "if not public.org_branding_on() or not public.is_org_admin(p_org) then",
    "if v_version <> p_expected_version then", "update public.org_branding b set"];
  let at = -1;
  for (const step of order) { const i = s.indexOf(step, at + 1); assert.ok(i > at, `in order: ${step}`); at = i; }
  assert.match(s, /logo_version = b\.logo_version \+ case when v_clear or v_logo then 1 else 0 end,/);
  assert.match(s, /version = b\.version \+ 1,/);
  for (const c of ["logo_rgba", "logo_width", "logo_height"]) assert.match(s, new RegExp(`${c} += case when v_clear then null when v_logo then p_${c} +else b\\.${c} +end`), `${c} set together`);
  assert.match(s, /if p_expected_version is null or p_expected_version < 0 then raise/);
  assert.doesNotMatch(s, /delete |storage\./i, "replacing or clearing is one row update");
  assert.match(M, /logo_version bigint not null default 0 check \(logo_version >= 0\)/);
});

test("rollback: contains first, removes every way in, keeps the data, verifies, repeatable", () => {
  const off = R.indexOf("update public.org_branding_switch set enabled = false, changed_at = now() where only_row;");
  assert.ok(off > 0 && off < R.indexOf("drop function"), "switch off before anything is removed");
  for (const f of [SET_SIG, "get_org_logo(uuid, bigint)", "get_org_branding(uuid)", "org_branding_available()", "org_branding_on()"])
    assert.ok(R.includes(`drop function if exists public.${f};`), `idempotent drop: ${f}`);
  assert.match(R, /revoke all on public\.org_branding, public\.org_branding_switch from public, anon, authenticated, service_role;/);
  assert.doesNotMatch(R, /drop table|truncate|delete from|alter table/i, "branding data and its pixel constraint are kept");
  assert.doesNotMatch(R, /storage\./, "nothing in Storage to clean up");
  assert.match(R, /raise exception 'POSTCHECK: a branding function is still present'/);
  assert.match(R, /raise exception 'POSTCHECK: a client role can still reach company branding'/);
  assert.match(R, /raise exception 'POSTCHECK: branding is not switched off'/);
  assert.match(R, /is distinct from 'mavs:d4:rev3'/, "refuses anything but the revision 3 tables");
  assert.equal((R.match(/^begin;$/gm) || []).length, 1); assert.equal((R.match(/^commit;$/gm) || []).length, 1);
});

test("re-applying after rollback reuses the kept tables and data, with branding still off", () => {
  assert.match(M, /create table if not exists public\.org_branding \(/);
  assert.match(M, /create table if not exists public\.org_branding_switch \(/);
  assert.match(M, /comment on table public\.org_branding is 'mavs:d4:rev3';/);
  assert.match(M, /raise exception 'PREFLIGHT: org_branding \/ org_branding_switch exist but are not the D4 revision 3 tables'/);
  assert.match(M, /raise exception 'PREFLIGHT: already applied'/);
  const cols = [...M.slice(M.indexOf("create table if not exists public.org_branding ("), M.indexOf("constraint org_branding_logo_pixels")).matchAll(/^\s{2}(\w+) /gm)].map((m) => m[1]);
  assert.deepEqual(cols, M.match(/v_cols  text := '([^']+)'/)[1].split(",").map((c) => c.split(":")[0]), "shape check matches the table, in order");
  for (const f of ["set_org_branding(uuid,bigint,text,text,bytea,integer,integer,boolean)", "get_org_branding(uuid)", "get_org_logo(uuid,bigint)", "org_branding_on()", "org_branding_available()"])
    assert.ok(M.includes(`to_regprocedure('public.${f}') is not null`), f);
  assert.equal((M.match(/^begin;$/gm) || []).length, 1); assert.equal((M.match(/^commit;$/gm) || []).length, 1);
});

test("every function: fixed empty search path, security definer", () => {
  const fns = [...M.matchAll(/create or replace function public\.(\w+)\([^)]*\)[\s\S]*?(?= as \$)/g)];
  assert.equal(fns.length, 5);
  for (const [txt, name] of fns) { assert.match(txt, /set search_path = ''/, name); assert.match(txt, /security definer/, name); }
});
