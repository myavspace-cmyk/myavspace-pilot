import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProfileView from "../../src/app/pro/ProfileView.tsx";

const p = {
  id: "u1", slug: "jordan-reyes", viewer: "self", visibility: "members", name: "Jordan Reyes",
  role_title: null, city: null, state: null, years: null, languages: [], work_authorized: null,
  bio: null, website: null, avatar: null, avatar_pos: "50% 50%", cover: null, cover_is_default: true,
  cover_pos: "50% 50%", travel_ready: null, travel_radius: null, service_areas: [],
  account_verified: false, background_check: "none", positions: [], skills: [], certs: [],
  availability: { status: null }, completion: { pct: 50, items: [{ key: "preferred", done: false }, { key: "photo", done: true }] },
};
const edit = { skillsEditor: null, quiz: {}, shareUrl: "https://example.com/pro/jordan-reyes", discoverable: false,
  companies: [{ id: "o1", name: "Example Labor", kind: "labor" }], canInvoice: true };
const render = (props = {}) => renderToStaticMarkup(React.createElement(ProfileView, { p, today: "2026-12-29", ...props }));

test("owner sees progress, the next step and account shortcuts", () => {
  const html = render({ edit });
  assert.match(html, /data-testid="profile-progress"/);
  assert.match(html, /<progress[^>]*value="50"/);
  assert.match(html, /Preferred position/);
  assert.match(html, /Example Labor/);
  assert.match(html, /Documents &amp; credentials/);
  assert.match(html, /href="\/invoices"/);
  assert.match(html, /href="\/settings"/);
});

test("public profiles do not expose owner progress or company shortcuts", () => {
  const html = render({ p: { ...p, viewer: "public" } });
  assert.doesNotMatch(html, /data-testid="profile-progress"|Example Labor|Documents &amp; credentials|href="\/invoices"/);
});

test("unavailable company data and invoice permissions are respected", () => {
  const html = render({ edit: { ...edit, companies: undefined, canInvoice: false } });
  assert.match(html, /Company information is unavailable/);
  assert.doesNotMatch(html, /href="\/invoices"/);
});

test("completed profiles show completion without a next step", () => {
  const html = render({ p: { ...p, completion: { pct: 100, items: [{ key: "photo", done: true }] } }, edit });
  assert.match(html, /Profile complete/);
  assert.doesNotMatch(html, /<span>Next step<\/span>/);
});
