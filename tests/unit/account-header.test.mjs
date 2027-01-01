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

test("the fixed bottom menu bar has square corners", async () => {
  const css = await read("src/app/account-header.css");
  assert.match(css, /\.app \.tmenu \.tm-bar\s*\{\s*border-radius:\s*0\s*!important\s*;/);
});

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

test("header uses the company logo or the MyAVSpace wordmark", async () => {
  const shell = await read("src/app/Shell.tsx");
  const logo = await read("src/app/HeaderLogo.tsx");
  const mark = await read("src/app/PlatformLogo.tsx");
  const css = await read("src/app/platform-logo.css");
  assert.match(shell, /const headerCompanyLogo = brand\?\.kind === "company" \? brand\.logoUrl : null/);
  assert.match(shell, /<HeaderLogo companyLogoUrl=\{headerCompanyLogo\} companyLogoDarkUrl=\{headerCompanyDarkLogo\} darkInk=\{headerDarkInk\} showPlatformLogo=\{showPlatformLogo\}/);
  assert.doesNotMatch(logo, /account-favicon|personIcon/);
  assert.match(logo, /\(showPlatformLogo \|\| isPlatformBrand\) \? <PlatformLogo darkInk=\{darkInk\}/);
  assert.match(shell, /fallbackName=\{brand.name\} isPlatformBrand=\{brand.kind === "platform"\}/);
  assert.match(mark, /logo-watermark-white\.png/);
  assert.match(mark, /logo-watermark-dark\.png/);
  assert.match(css, /\.platform-logo-mark\.dark-ink img\s*\{\s*filter:\s*brightness\(0\)/);
  assert.match(shell, /tokens\(brand\.primary, "light"\)\.onpri === "#000000"/);
  const tokens = await read("src/app/tokens.css");
  assert.match(tokens, /--accent-on:#ffffff/);
});
