import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { INTRO_HEAD_SCRIPT } from "../../src/lib/intro.ts";

const read = p => readFileSync(p, "utf8");

test("login button stays flat on hover and tagline is limited to login", () => {
  const css = read("src/app/login/login.css");
  const rule = css.match(/\.lg-pri,\.lg-pri:hover,\.lg-pri:active\{([^}]+)\}/)?.[1];
  assert.ok(rule);
  assert.match(rule, /background:#8208c9/);
  assert.match(rule, /box-shadow:none/);
  assert.match(rule, /filter:none/);
  assert.match(css, /\.lg-slogan\{[^}]*color:var\(--lg-accent-ink\)/);
  assert.match(read("src/app/login/page.tsx"), /showSlogan/);
  assert.match(read("src/app/login/AuthShell.tsx"), /showSlogan = false/);
});

test("installed launches skip the animation", () => {
  for (const ios of [false, true]) {
    const attrs = {};
    const ctx = { location: { pathname: "/launch" }, navigator: { standalone: ios },
      matchMedia: q => ({ matches: !ios && q.includes("standalone") }),
      sessionStorage: { getItem: () => null, setItem: () => { throw new Error("unexpected intro"); } },
      document: { documentElement: { hasAttribute: () => false, setAttribute: (k,v) => { attrs[k] = v; } } } };
    ctx.window = ctx;
    vm.runInNewContext(INTRO_HEAD_SCRIPT, ctx);
    assert.equal(attrs["data-intro"], undefined);
  }
  assert.match(read("src/app/manifest.webmanifest/route.ts"), /start_url: "\/launch"/);
  assert.match(read("src/proxy.ts"), /if \(!user && path !== "\/"/);
  assert.match(read("src/app/launch/route.ts"), /home.searchParams.set\("app_launch", "1"\)/);
  assert.match(read("src/app/AutoLogout.tsx"), /!launched && \(fresh/);
});
