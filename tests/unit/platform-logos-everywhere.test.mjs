// Every MyAVSpace logo comes from Super Admin uploads (Admin > Customization); built-in images are only the fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUILT_IN, LOGO_FILE, PLATFORM_LOGO_KINDS, PUBLIC_LOGO_KINDS, isPublicLogoKind, logoAddress, parsePlatformLogoAssets } from "../../src/lib/platform-logo-assets.ts";

const sql = readFileSync("supabase/migrations/20261230040000_platform_logos_everywhere.sql", "utf8");
const read = (p) => readFileSync(p, "utf8");

test("new upload slots: faded Dashboard logo (light, dark) and favicon", () => {
  assert.deepEqual([...PLATFORM_LOGO_KINDS], ["app_icon", "header", "sidebar", "sidebar_dark", "watermark", "watermark_dark", "favicon"]);
  assert.match(sql, /check \(kind in \('header','sidebar','sidebar_dark','app_icon','watermark','watermark_dark','favicon'\)\)/);
  assert.match(sql, /insert into public\.platform_logo_assets \(kind\) values \('watermark'\), \('watermark_dark'\), \('favicon'\) on conflict \(kind\) do nothing;/);
  assert.match(sql, /p_kind not in \('header','sidebar','sidebar_dark','app_icon','watermark','watermark_dark','favicon'\)/);
  assert.match(sql, /perform public\.admin_require_super\(true\);/, "saving stays Super Admin, fresh sign-in");
  const editor = read("src/app/admin/customization/PlatformLogoEditor.tsx");
  for (const l of ["Faded Dashboard logo (light mode)", "Faded Dashboard logo (dark mode)", "Browser tab icon (favicon)"]) assert.ok(editor.includes(l), l);
});

test("works before and after the migration: missing new slots are hidden, not an error", () => {
  const old = { app_icon: { version: 2, hasLogo: true }, header: { version: 3, hasLogo: true }, sidebar: { version: 1, hasLogo: true }, sidebar_dark: { version: 1, hasLogo: true } };
  const p = parsePlatformLogoAssets(old);
  assert.ok(p && p.watermark.missing && p.favicon.missing && !p.header.missing);
  assert.match(read("src/app/admin/customization/PlatformLogoEditor.tsx"), /PLATFORM_LOGO_KINDS\.filter\(kind => !assets\[kind\]\.missing\)/);
  assert.match(read("src/app/api/platform-logo/route.ts"), /if \(error && kind === "header"\) \(\{ data, error \} = await sb\.rpc\("get_platform_nav_logo"/);
});

test("stable addresses redirect to the newest upload, else the built-in image", () => {
  assert.deepEqual(LOGO_FILE, { "header.png": "header", "watermark.png": "watermark", "watermark-dark.png": "watermark_dark", "favicon.png": "favicon" });
  assert.equal(logoAddress("watermark_dark"), "/brand-logo/watermark-dark.png");
  assert.equal(BUILT_IN.favicon, "/brand/favicon-white.svg");
  const route = read("src/app/brand-logo/[file]/route.ts");
  assert.match(route, /sb\.rpc\("platform_public_logos"\)/);
  assert.match(route, /`\/api\/platform-logo\?kind=\$\{kind\}&v=\$\{v\}`/);
  const pub = read("src/proxy.ts").split("const PUBLIC = [")[1].split("]")[0];
  assert.ok(pub.includes('"/brand-logo/"') && pub.includes('"/api/platform-logo"'), "logo addresses are public");
});

test("only brand logos are public; side-menu logos keep their rules", () => {
  assert.deepEqual([...PUBLIC_LOGO_KINDS], ["header", "watermark", "watermark_dark", "favicon"]);
  assert.ok(!isPublicLogoKind("sidebar") && !isPublicLogoKind("app_icon"));
  assert.match(sql, /a\.kind in \('header','watermark','watermark_dark','favicon'\) and a\.version = p_version/);
  assert.match(sql, /grant execute on function public\.platform_public_logos\(\), public\.get_platform_public_logo\(text, bigint\) to anon, authenticated;/);
});

test("every place that showed the built-in logo now uses the upload-backed address", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /background:url\(\/brand-logo\/watermark\.png\) no-repeat right top\/contain\}/);
  assert.equal((css.match(/\.wm-anchor \.wm\{background-image:url\(\/brand-logo\/watermark-dark\.png\)\}/g) ?? []).length, 2);
  assert.equal((read("src/app/landing/Landing.tsx").match(/\/brand-logo\/header\.png/g) ?? []).length, 3);
  for (const f of ["src/app/pro/[slug]/page.tsx", "src/app/pro/[slug]/print/page.tsx", "src/app/login/AuthShell.tsx", "src/app/pro/ProfileView.tsx"])
    assert.match(read(f), /\/brand-logo\/header\.png/, f);
  assert.match(read("src/app/page.tsx"), /url: SITE_URL \+ "\/share-preview\.png"/);
  assert.match(read("src/app/share-preview.png/route.tsx"), /"get_platform_public_logo", \{ p_kind: "watermark_dark", p_version: version \}/);
  assert.match(read("src/app/api/account-favicon/route.ts"), /new URL\("\/brand-logo\/favicon\.png", req\.url\)/);
  assert.match(read("supabase/functions/_shared/transactional-email.ts"), /\$\{appUrl\}\/brand-logo\/header\.png/);
});

test("MAVS Admin sign-in shows the uploaded logo instead of the dot and text", () => {
  const card = read("src/app/mavs-admin/Card.tsx");
  assert.match(card, /<span className="adm-logo" role="img" aria-label="MyAVSpace" data-testid="admin-signin-logo" \/>/);
  assert.ok(!card.includes("<i></i>MyAVSpace"));
  const css = read("src/app/globals.css");
  assert.match(css, /\.adm-card \.logo \.adm-logo\{[^}]*background:url\(\/brand-logo\/watermark\.png\)/);
  assert.equal((css.match(/\.adm-card \.logo \.adm-logo\{background-image:url\(\/brand-logo\/watermark-dark\.png\)\}/g) ?? []).length, 2);
});

test("admin sign-in logo scales proportionally beside its badge", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /\.adm-card \.logo\{[^}]*justify-content:space-between/);
  assert.match(css, /\.adm-card \.logo \.adm-logo\{[^}]*width:min\(132px,46%\);height:auto;aspect-ratio:640\/331/);
  assert.match(css, /\.adm-card \.logo \.adm-chip\{flex:none\}/);
});
