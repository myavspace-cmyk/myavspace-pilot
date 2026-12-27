import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { brandCss } from "../../src/lib/brand.ts";

const read = (path) => readFile(new URL("../../" + path, import.meta.url), "utf8");
const block = (css, selector) => {
  const at = css.indexOf(selector + " {");
  assert.ok(at >= 0, selector + " rule exists");
  return css.slice(at, css.indexOf("}", at));
};

test("account header stays at the top with the session logo centered", async () => {
  const css = await read("src/app/account-header.css");
  const header = block(css, ".app .top.account-header");
  assert.match(header, /position:\s*sticky;/);
  assert.match(header, /top:\s*0;/);
  assert.match(header, /grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, auto\) minmax\(0, 1fr\)/);
  const logo = block(css, ".account-header-logo");
  assert.match(logo, /grid-column:\s*2;/);
  assert.match(logo, /justify-content:\s*center;/);
  const menu = await read("src/app/demo.css");
  assert.match(menu, /\.tmenu\{display:block;position:fixed;left:0;right:0;bottom:0;/, "mobile menu bar stays fixed");
});

test("header and mobile menu bar use the shared brand tokens, not hardcoded colors", async () => {
  const css = await read("src/app/account-header.css");
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const header = block(code, ".app .top.account-header");
  assert.match(header, /background:\s*var\(--pri\);/);
  assert.match(header, /color:\s*var\(--onpri\);/);
  assert.doesNotMatch(code, /#[0-9a-f]{3,8}\b|rgba?\(/i, "no literal colors in the header stylesheet");
  assert.doesNotMatch(code, /--account-header-/, "no header-only color variables");
  const menu = await read("src/app/demo.css");
  assert.match(menu, /\.tm-bar\{[^}]*background:var\(--pri\);color:var\(--onpri\)/, "menu bar shares the same tokens");
  const shell = await read("src/app/Shell.tsx");
  assert.doesNotMatch(shell, /#8208c9|--account-header-|contrast\(/i, "the shell sets no header colors of its own");
});

test("company branding recolors the shared header tokens with accessible ink", () => {
  // The bars follow the company because brandCss overrides --pri/--onpri on the branded app shell.
  for (const color of ["#0a7cff", "#ffd400", "#1b5e20"]) {
    const css = brandCss(color);
    assert.match(css, /^\.app\[data-brand=company\]\{--pri:#[0-9a-f]{6};[^}]*--onpri:#(?:ffffff|000000);/);
  }
  assert.match(brandCss("#ffd400"), /\.app\[data-brand=company\]\{[^}]*--onpri:#000000/, "a light company color gets dark ink");
  assert.match(brandCss("#1b5e20"), /\.app\[data-brand=company\]\{[^}]*--onpri:#ffffff/, "a dark company color gets light ink");
});

test("header uses session-aware logos and refreshes after a personal logo change", async () => {
  const shell = await read("src/app/Shell.tsx");
  const logo = await read("src/app/HeaderLogo.tsx");
  assert.match(shell, /const headerPlatform = inAdmin \|\| \(memberships\.length === 0 && isFreelancer\);/);
  assert.match(shell, /<HeaderLogo platform=\{headerPlatform\} \/>/);
  assert.match(logo, /\/api\/account-favicon/);
  assert.match(logo, /mavs-favicon-refresh/);
  // The platform header is never company-branded, and tokens.css keeps its ink white, so the white watermark fits.
  assert.match(logo, /platform \? "\/brand\/logo-watermark-white\.png"/);
  const tokens = await read("src/app/tokens.css");
  assert.match(tokens, /--accent-on:#ffffff/);
  assert.equal((tokens.match(/--accent-on:/g) || []).length, 1, "no theme overrides the default ink");
});
