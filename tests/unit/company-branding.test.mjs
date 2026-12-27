// Dynamic company branding (ships disabled: company_branding). Pure rules, accessibility of derived colors, CSS
// safety, logo checks and shell wiring. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveBrand, normalizeHex, monogram, tokens, contrast, brandCss, cleanSlogan, logoPath } from "../../src/lib/brand.ts";

const D = "a0000000-0000-4000-8000-00000000000d", E = "a0000000-0000-4000-8000-00000000000e", A = "a0000000-0000-4000-8000-00000000000a";
const m = (id, kind, name = "Test Productions") => ({ org_id: id, orgs: { id, name, kind } });
const row = (o) => ({ org_id: D, primary_color: "#1f6feb", slogan: "Sound you can feel", logo_url: `/api/company-logo/${D}?v=3`, ...o });

test("who sees which brand", () => {
  assert.equal(resolveBrand([], false, null).kind, "platform");                                       // freelancer
  assert.equal(resolveBrand([m(D, "production")], true, row()).kind, "platform");                    // MAVS admin area
  assert.equal(resolveBrand([m(D, "production")], false, row()).kind, "company");                    // same admin elsewhere
  assert.equal(resolveBrand([], true, null).kind, "platform");
  for (const kind of ["production", "labor", "planner"]) {                                             // each company kind
    const b = resolveBrand([m(D, kind)], false, row());
    assert.deepEqual([b.kind, b.orgId, b.name, b.primary, b.slogan], ["company", D, "Test Productions", "#1f6feb", "Sound you can feel"]);
  }
  // staff, labor and warehouse departments are memberships of the same company: same brand
  assert.equal(resolveBrand([m(D, "production"), m(D, "production")], false, row()).orgId, D);
  // more than one company: MyAVSpace (no company's brand next to another's work)
  assert.equal(resolveBrand([m(D, "production"), m(E, "production", "Rival")], false, row()).kind, "platform");
  assert.equal(resolveBrand([m(A, "planner", "Planning"), m(D, "production")], false, row()).kind, "platform");
});
test("branding from another company is never applied", () => {
  const b = resolveBrand([m(D, "production")], false, row({ org_id: E }));
  assert.deepEqual([b.kind, b.name, b.primary, b.slogan, b.logoUrl], ["company", "Test Productions", null, null, null]);
});
test("company without settings: its name with MyAVSpace colors and a monogram", () => {
  const b = resolveBrand([m(D, "production")], false, null);
  assert.deepEqual([b.kind, b.primary, b.logoUrl], ["company", null, null]);
  assert.equal(monogram("Test Productions"), "TP");
  assert.equal(monogram("Acme"), "AC");
  assert.equal(monogram("  "), "?");
});
test("values are normalised and unsafe ones dropped", () => {
  assert.equal(normalizeHex("1F6FEB"), "#1f6feb");
  for (const bad of ["red", "#12345", "#1234567", "#12345g", "#123456;}body{display:none", "", null]) assert.equal(normalizeHex(bad), null, String(bad));
  assert.equal(resolveBrand([m(D, "production")], false, row()).logoUrl, `/api/company-logo/${D}?v=3`);
  // Only this app's own logo route for this very company: no signed Storage URLs, other companies or other paths.
  for (const u of ["javascript:alert(1)", "http://plain", "https://x.supabase.co/storage/v1/object/sign/org-logos/a.png?token=t",
    `/api/company-logo/${E}?v=3`, `/api/company-logo/${D}?v=0`, `/api/company-logo/${D}`, `/api/company-logo/${D}?v=3&x=1`, `//evil.test/api/company-logo/${D}?v=3`, `/api/company-logo/${D}/../x?v=3`])
    assert.equal(resolveBrand([m(D, "production")], false, row({ logo_url: u })).logoUrl, null, u);
  assert.equal(logoPath(D, 3), `/api/company-logo/${D}?v=3`);
  for (const [o, v] of [[D, 0], [D, -1], [D, 1.5], [D, Number.MAX_SAFE_INTEGER + 1], ["../x", 3], ["", 3]]) assert.equal(logoPath(o, v), null, `${o} ${v}`);
  assert.equal(cleanSlogan("  a   b  "), "a b");
  assert.equal(cleanSlogan("x".repeat(200)).length, 80);
  assert.equal(cleanSlogan("   "), null);
});
test("derived colors meet WCAG AA in light and dark for any brand color", () => {
  const samples = ["#ffffff", "#000000", "#ffff00", "#00ff00", "#8208c9", "#1f6feb", "#777777", "#ff0000", "#0000ff", "#f5f5dc"];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 400; i++) samples.push("#" + [0, 0, 0].map(() => Math.floor(rnd() * 256).toString(16).padStart(2, "0")).join(""));
  for (const c of samples) for (const theme of ["light", "dark"]) {
    const t = tokens(c, theme);
    const bg = theme === "light" ? "#ffffff" : "#17151f";
    assert.ok(contrast(t.pri, t.onpri) >= 4.5, `${c} ${theme} button ${contrast(t.pri, t.onpri)}`);
    assert.ok(contrast(t.prit, bg) >= 4.5, `${c} ${theme} text ${contrast(t.prit, bg)}`);
    for (const v of Object.values(t)) assert.match(v, /^#[0-9a-f]{6}$/);
  }
});
test("brand CSS: scoped to the company shell, light + dark, only hex values", () => {
  const css = brandCss("#1f6feb");
  assert.match(css, /^\.app\[data-brand=company\]\{--pri:#[0-9a-f]{6};/);
  assert.match(css, /html:root\[data-app-theme=dark\] \.app\[data-brand=company\]\{/);
  assert.match(css, /@media \(prefers-color-scheme:dark\)\{html:root:not\(\[data-app-theme=light\]\) \.app\[data-brand=company\]\{/);
  const decl = "--pri:;--prih:;--prit:;--pribg:;--onpri:;--qz-pur:;--qz-line:;--qz-pur-h:;--qz-pur-a:;--qz-ink:;--qz-soft:;--qz-tint:;--peak1:;--peak2:;--peakline:;--peakink:";
  assert.equal(css.replace(/#[0-9a-f]{6}/g, ""), `.app[data-brand=company]{${decl}}html:root[data-app-theme=dark] .app[data-brand=company]{${decl}}` +
    `@media (prefers-color-scheme:dark){html:root:not([data-app-theme=light]) .app[data-brand=company]{${decl}}}` +
    ".app[data-brand=company] .qz-btn.pri{color:var(--onpri)}", "nothing but validated hex values is interpolated");
  // every purple brand token used by the stylesheets is overridden (quiz, calendar heat, core)
  const sheets = ["src/app/demo.css", "src/app/globals.css"].map((f) => readFileSync(f, "utf8")).join("");
  for (const v of ["--pri", "--prih", "--prit", "--pribg", "--qz-pur", "--qz-line", "--qz-pur-h", "--qz-pur-a", "--qz-ink", "--qz-soft", "--qz-tint", "--peak1", "--peak2", "--peakline", "--peakink"]) {
    assert.ok(sheets.includes(`${v}:`), `${v} is a real token`); assert.ok(css.includes(`${v}:#`), `${v} follows the company color`);
  }
  assert.equal(brandCss("red;}*{display:none"), "");
  assert.equal(brandCss(null), "");
});
// Logo files: see company-branding.media.test.mjs (full validation, shared with the database's org_logo_check).
test("shell wiring: off = today's header; watermark only on Home; per request, nothing stored in the browser", () => {
  const sh = readFileSync("src/app/Shell.tsx", "utf8"), br = readFileSync("src/app/Brand.tsx", "utf8");
  assert.match(sh, /featureOn\("company_branding"\) \? await loadBrand\(sb, memberships, inAdmin\) : null/);
  assert.match(sh, /\{brand \? <BrandLogo brand=\{brand\} where="side" \/> : <div className="logo"><i><\/i>MyAVSpace <small>Pilot<\/small><\/div>\}/);
  // Top bar (#120): one centered session logo; its colors come from the shared tokens, which brandCss overrides per company.
  assert.match(sh, /<header className="top account-header">\s*<HeaderLogo platform=\{headerPlatform\} \/>/);
  assert.match(sh, /const headerPlatform = inAdmin \|\| \(memberships\.length === 0 && isFreelancer\);/);
  assert.doesNotMatch(sh, /where="top"|<BrandMark|--account-header-/, "no second top logo and no header color variables");
  assert.match(sh, /<div className="app" data-brand=\{brand\?\.kind\} data-brand-org=\{brand\?\.orgId \?\? undefined\}>/, "no inline colors on the app shell");
  assert.match(sh, /\{brand\?\.kind === "company" && brand\.primary && <style data-testid="brand-style"/);
  assert.equal((sh.match(/data-testid="watermark"/g) || []).length, 1);
  // Home keeps the watermark unless the page opts out (#121): only the independent freelancer dashboard does.
  assert.match(sh, /\{active === "\/" && !hideHomeWatermark && <div className="wm-anchor"><span className="wm"/);
  assert.match(sh, /hideHomeWatermark\?: boolean;/, "opt-out is optional, so every other page keeps the watermark");
  const home = readFileSync("src/app/page.tsx", "utf8");
  assert.equal((home.match(/hideHomeWatermark/g) || []).length, 1, "exactly one Home view hides it");
  const at = home.indexOf("if (showFreelancerHome(s)) {");
  assert.ok(at >= 0, "freelancer dashboard branch exists");
  assert.match(home.slice(at).match(/<Shell\b[^>]*>/)[0], /^<Shell hideHomeWatermark /, "it is the freelancer dashboard's Shell");
  assert.match(sh, /sb\.rpc\("get_org_branding", \{ p_org: first\.orgId \}\)/, "branding through the checked database function");
  assert.match(sh, /if \(!row \|\| row\.org_id !== first\.orgId\) return first;/, "only this company's row");
  assert.match(sh, /row\.has_logo === true \? logoPath\(first\.orgId, row\.logo_version\) : null/, "logo from this app's route");
  assert.doesNotMatch(sh, /org-logos|createSignedUrl|from\("org_branding"\)/, "no Storage, no signed URLs, no direct table read");
  for (const src of [sh, br]) assert.doesNotMatch(src, /localStorage|sessionStorage|document\.cookie|"use client"/);
  delete process.env.MAVS_FEATURES;
  return import("../../src/lib/flags.ts").then(({ featureOn }) => assert.equal(featureOn("company_branding"), false));
});
test("admin settings: switch-gated, admins only, validated, one locked database call, nothing uploaded", () => {
  const act = readFileSync("src/app/team/branding-actions.ts", "utf8"), page = readFileSync("src/app/team/page.tsx", "utf8");
  const ed = readFileSync("src/app/team/BrandingEditor.tsx", "utf8");
  assert.match(act, /if \(!featureOn\("company_branding"\)\) redirect/);
  assert.ok(act.indexOf("logoFromUpload(") < act.indexOf('sb.rpc("set_org_branding"'), "upload fully decoded before the database");
  assert.match(act, /p_logo_rgba: logo\?\.p_logo_rgba \?\? null, p_logo_width: logo\?\.p_logo_width \?\? null, p_logo_height: logo\?\.p_logo_height \?\? null/, "pixels and size only");
  assert.match(act, /p_expected_version: version/, "saves carry the version the page was loaded at");
  assert.doesNotMatch(act, /\.storage\b|\.upload\(|\.remove\(|Date\.now\(\)/, "no Storage upload, delete or timestamp keys");
  assert.equal((act.match(/sb\.rpc\(/g) || []).length, 1, "exactly one database call");
  assert.match(ed, /<input type="hidden" name="version" value=\{String\(r\?\.version \?\? 0\)\} \/>/);
  assert.match(page, /const admin = s\.memberships\.filter\(\(m\) => m\.role === "admin"\);/);
  assert.match(page, /featureOn\("company_branding"\) && brandOrgs\.length \? await loadBrandingSettings/);
  assert.doesNotMatch(page, /from\("org_branding"\)/, "no direct table read");
});

test("semantic colours are never overridden: confirmed, pending, declined, cancelled, warnings, errors", () => {
  for (const c of ["#8208c9", "#00ff00", "#ff0000", "#ffd400", "#000000", "#ffffff", "#123456"]) {
    const css = brandCss(c);
    for (const v of ["--green", "--greenbg", "--amber", "--amberbg", "--red", "--redd", "--redbg", "--wk-conf", "--wk-pend", "--wk-pend2", "--muted", "--ink", "--line", "--bg", "--card"]) {
      assert.doesNotMatch(css, new RegExp(`${v}\\s*:`), `${c} must not set ${v}`);
    }
    assert.doesNotMatch(css, /border-radius|font-family|font-size/, "corners and typography stay as designed");
  }
});
test("Shell: platform branding is decided by the admin area, not by who the person is", () => {
  const sh = readFileSync("src/app/Shell.tsx", "utf8");
  assert.match(sh, /const inAdmin = !!adm && active\.startsWith\("\/admin"\);/);
  assert.doesNotMatch(sh, /loadBrand\(sb, memberships, !!adm\)/);
});
