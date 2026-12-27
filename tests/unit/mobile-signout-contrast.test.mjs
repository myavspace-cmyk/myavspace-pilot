import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../../" + path, import.meta.url), "utf8");

test("mobile sign-out uses explicit theme colors in every interaction state", async () => {
  const css = await read("src/app/globals.css");
  const rule = (selector) => {
    const start = css.indexOf(selector + "{");
    assert.ok(start >= 0, selector + " exists");
    return css.slice(start, css.indexOf("}", start));
  };
  assert.match(rule(".drawer .dr-user form .btn"), /color:var\(--ink\)/);
  assert.match(rule(".drawer .dr-user form .btn"), /background:var\(--card\)/);
  assert.match(rule(".drawer .dr-user form .btn:hover"), /color:var\(--ink\)/);
  assert.match(rule(".drawer .dr-user form .btn:focus-visible"), /outline:2px solid var\(--focus\)/);
  const themes = await read("src/app/demo.css");
  assert.match(themes, /--ld1:#16141c/);
  assert.match(themes, /--ld1:#f2f0f8/);
  const menu = await read("src/app/MobileMenu.tsx");
  assert.match(menu, /data-testid="drawer-signout">Sign out<\/button>/);
});
