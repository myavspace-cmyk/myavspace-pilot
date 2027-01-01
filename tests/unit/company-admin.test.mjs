// Company Admin panel, phase 1 (branding + company sign-in link). Behaviour: tests/db/company-admin/run.sh (20 checks).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validSlug } from "../../src/lib/company-signin.ts";

const read = (p) => readFileSync(p, "utf8");
const sql = read("supabase/migrations/20261231010000_company_admin_signin.sql");

test("link names: 3-40 lowercase letters, digits, single dashes (same rule as the database)", () => {
  for (const ok of ["acme", "acme-av", "a1b", "stage-right-productions"]) assert.ok(validSlug(ok), ok);
  for (const bad of ["ab", "-acme", "acme-", "Acme", "a--b", "acme av", "a".repeat(41), null]) assert.ok(!validSlug(bad), String(bad));
  assert.match(sql, /check \(slug ~ '\^\[a-z0-9\]\(\[a-z0-9-\]\{1,38\}\)\[a-z0-9\]\$' and slug !~ '--'\)/);
});

test("panel: admins of paid companies only; paid = paid plan in trial or active, not expired", () => {
  assert.match(sql, /s\.status in \('trial', 'active'\)/);
  assert.match(sql, /coalesce\(p\.monthly_price, 0\) > 0 or coalesce\(p\.pct, 0\) > 0/);
  assert.match(sql, /select auth\.uid\(\) is not null and public\.is_org_admin\(p_org\) and public\.company_is_paid\(p_org\)/);
  for (const f of ["company_signin_get", "company_signin_save", "company_admin_log_list"])
    assert.match(sql.split(`function public.${f}(`)[1].split("$$;")[0], /if not public\.company_admin_access\(p_org\) then raise exception/, f);
});

test("public link shows only while on, paid, not moderated; branding parts only while branding is on", () => {
  const pub = sql.split("function public.company_signin_public(")[1].split("$$;")[0];
  assert.match(pub, /where l\.slug = lower\(p_slug\) and l\.enabled and o\.moderated_at is null and public\.company_is_paid\(o\.id\)/);
  assert.match(pub, /'color', case when public\.org_branding_on\(\) then b\.primary_color end/);
  assert.match(sql, /enabled boolean not null default false/);
  assert.match(sql, /grant execute on function public\.company_signin_public\(text\), public\.company_signin_logo\(text, bigint\) to anon, authenticated;/);
  assert.match(sql, /revoke all on public\.company_signin_links from anon, authenticated;/);
});

test("reserved names and an unchangeable activity log", () => {
  assert.match(sql, /p_slug = any \(array\['admin','mavs','mavs-admin','myavspace'/);
  assert.match(sql, /create trigger company_admin_log_no_update before update or delete on public\.company_admin_log/);
  assert.match(sql, /perform public\.log_company_admin\(p_org, case when coalesce\(p_enabled, false\) then 'signin_link\.on' else 'signin_link\.off' end, s\);/);
});

test("app: switch-gated panel, menu entry, branded sign-in page with Powered by MyAVSpace", () => {
  const shell = read("src/app/Shell.tsx");
  assert.match(shell, /\["\/company-admin", "Company Admin", "settings", companyAdmin\]/);
  assert.match(shell, /isAdmin && featureOn\("company_admin"\) && user \? sb\.rpc\("company_admin_orgs"\)/);
  // The signed-in user is known before the Company Admin check runs (shared lookup, src/lib/session.ts).
  assert.ok(shell.indexOf("const { supabase: sb, user } = await sessionUser();") > 0 && shell.indexOf("const { supabase: sb, user } = await sessionUser();") < shell.indexOf('sb.rpc("company_admin_orgs")'));
  assert.match(read("src/app/company-admin/page.tsx"), /if \(!featureOn\("company_admin"\)\) notFound\(\);/);
  assert.match(read("src/app/company-admin/actions.ts"), /if \(!featureOn\("company_admin"\)\) redirect\("\/"\);/);
  const login = read("src/app/login/[slug]/page.tsx");
  assert.match(login, /if \(!featureOn\("company_admin"\)\) notFound\(\);/);
  assert.match(login, /if \(!c\) notFound\(\);/);
  assert.match(login, /from=\{`\/login\/\$\{slug\}`\}/);
  assert.match(read("src/app/login/AuthShell.tsx"), /<p className="lg-powered" data-testid="powered-by"><span>Powered by<\/span><img src="\/brand-logo\/header\.png" alt="MyAVSpace" \/><\/p>/);
  assert.match(read("src/proxy.ts"), /"\/api\/company-signin-logo\/",/);
});

test("sign-in messages return to the company page; only well-formed company links are accepted", () => {
  const a = read("src/app/login/actions.ts");
  assert.match(a, /return \/\^\\\/login\\\/\[a-z0-9\]\(\?:\[a-z0-9-\]\{1,38\}\)\[a-z0-9\]\$\/\.test\(f\) \? f : "\/login";/);
  assert.equal((a.match(/, page\);/g) ?? []).length >= 5, true);
  assert.match(read("src/app/login/LoginForm.tsx"), /\{from && <input type="hidden" name="from" value=\{from\} \/>\}/);
});

test("branding editor reused in the panel and returns there after saving", () => {
  const act = read("src/app/team/branding-actions.ts");
  assert.match(act, /const dest = f\.get\("back"\) === "company-admin" \? "\/company-admin" : "\/team";/);
  assert.ok(!/^let dest/m.test(act), "no shared module state");
  assert.match(read("src/app/team/BrandingEditor.tsx"), /\{back && <input type="hidden" name="back" value=\{back\} \/>\}/);
  assert.match(read("src/app/company-admin/page.tsx"), /<BrandingEditor orgs=\{orgs\} rows=\{branding\.rows\} status=\{branding\.status\} themesAvailable=\{branding\.themesAvailable\} back="company-admin" \/>/);
});
