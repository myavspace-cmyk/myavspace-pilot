import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LOGIN_DEFAULT, normalizeLoginLook } from "../../src/lib/landing.ts";

const read = (p) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");

test("login defaults use the requested copy", () => {
  assert.equal(LOGIN_DEFAULT.subtitle, "Log in to your account.");
  assert.equal(LOGIN_DEFAULT.slogan, "Your Crew. Your Shows. Your Space.");
});

test("saved legacy login copy updates while custom copy is preserved", () => {
  const old = { ...LOGIN_DEFAULT, subtitle: "Log in to your MyAVSpace account.", slogan: "Connect. Collaborate. Create." };
  assert.deepEqual(normalizeLoginLook(old), LOGIN_DEFAULT);
  const custom = { ...old, subtitle: "Sign in to your workspace.", slogan: "Custom slogan.", logo: "/custom.png" };
  assert.deepEqual(normalizeLoginLook(custom), custom);
});

test("login uses the app theme and switches platform logo variants", () => {
  const css = read("src/app/login/login.css");
  const shell = read("src/app/login/AuthShell.tsx");
  assert.match(css, /var\(--bg,/);
  assert.match(css, /var\(--ink,/);
  assert.match(css, /prefers-color-scheme:dark/);
  assert.match(css, /data-app-theme=dark/);
  assert.match(css, /data-app-theme=light/);
  assert.match(shell, /\/brand-logo\/watermark\.png/);
  assert.match(shell, /\/brand-logo\/watermark-dark\.png/);
});
