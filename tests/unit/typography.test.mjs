// Typography: Merriweather Bold for titles and section headings, Inter for everything else; fonts loaded once in the
// root layout; the landing page's separate Playfair Display font removed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
test("root layout loads Inter and Merriweather (700) and imports typography.css", () => {
  const l = read("src/app/layout.tsx");
  assert.match(l, /family=Inter:wght@400;500;600;700/); assert.match(l, /family=Merriweather:wght@700;900/);
  assert.match(l, /import "\.\/typography\.css";/);
});
test("typography.css: headings Merriweather 700, body/nav/buttons/forms/tables Inter; no !important", () => {
  const c = read("src/app/typography.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(c, /--font-head:Merriweather,/); assert.match(c, /--font-body:Inter,/);
  assert.match(c, /html :is\(nav,button,input,select,textarea,label,table,th,td,\.btn\)\{font-family:var\(--font-body\)\}/);
  for (const sel of ["h1,h2,h3", ".top .ptitle", ".lp-h1,.lp-h2", ".lg-h1"]) assert.ok(c.includes(sel), sel);
  assert.match(c, /font-family:var\(--font-head\);font-weight:700/); assert.doesNotMatch(c, /!important/);
});
test("landing no longer loads Playfair Display", () => { assert.doesNotMatch(read("src/app/landing/Landing.tsx"), /Playfair/); });
