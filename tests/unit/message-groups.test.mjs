// Message groups: renders the real pages with fictional data, and checks the switch, the link and the migration's scope.
// Who may do what is enforced and tested in the database: tests/db/message-groups/run.sh.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeSupabase } from "./support/fake-supabase.mjs";

const P = {}; let render, lib, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  lib = await import("../../src/lib/groups.ts");
  for (const [k, f] of Object.entries({ messages: "messages/page.tsx", chat: "messages/groups/[id]/page.tsx", settings: "messages/groups/[id]/settings/page.tsx", fresh: "messages/groups/new/page.tsx" }))
    P[k] = (await import(`../../src/app/${f}`)).default;
} catch (e) { loadError = e; }
if (loadError && process.env.CI) throw loadError;
const skip = loadError ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
const read = (f) => readFileSync(f, "utf8");
const ok = (data) => ({ data, error: null });
const ID = "11111111-1111-4111-8111-111111111111"; const TOKEN = "a".repeat(64);
const person = (id, name, role = "member", status = "active", x = {}) => ({ id, name, avatar_path: null, avatar_pos: null, role, status, can_post: false, can_photo: false, reason: null, ...x });
const PEOPLE = [person("u1", "Jordan Reyes", "creator"), person("u2", "Sam Okafor", "admin"), person("u3", "Alex Kim"), person("u4", "Riley Chen", "member", "pending"), person("u5", "Casey Moss", "member", "removed", { reason: "Spam" })];
const group = (x = {}) => ({ id: ID, title: "Chicago Audio Crew", details: "FOH, mons and RF.", color: "#0f766e", photo: null, role: "creator", join_mode: "link", always_approve: false, post_mode: "chosen", photo_mode: "everyone",
  paused: false, pause_reason: null, closed: false, photos_allowed: true, may_post: true, may_photo: true, max_message: 2000, max_members: 500, muted: false, invite: { token: TOKEN, on: true }, reasons: ["Spam", "Harassment", "Other"], people: PEOPLE, ...x });
const member = (x = {}) => group({ role: "member", invite: null, reasons: null, people: PEOPLE.slice(0, 3), ...x });
const MSGS = [{ id: 1, author: "u2", name: "Sam Okafor", at: "2026-12-30T15:00:00Z", deleted: false, mine: false, body: "Load-in moved to 7 AM <b>", photo: null },
  { id: 2, author: "u3", name: "Alex Kim", at: "2026-12-30T15:02:00Z", deleted: true, mine: false, body: "", photo: null }, { id: 3, author: "u1", name: "Jordan Reyes", at: "2026-12-30T15:05:00Z", deleted: false, mine: true, body: "Thanks. See everyone at the dock.", photo: null }];
async function page(name, Page, rpc, { sp = {}, on = true, uid = "u1" } = {}) {
  const was = process.env.MAVS_FEATURES; process.env.MAVS_FEATURES = on ? "message_groups" : "";
  try {
    const supabase = fakeSupabase({ rpc });
    globalThis.__TEST_SESSION__ = { supabase, user: { id: uid }, profile: { id: uid, full_name: "Jordan Reyes" }, memberships: [], membershipsError: false, isFreelancer: true, freelancerOf: [] };
    const out = render(await Page({ searchParams: Promise.resolve(sp), params: Promise.resolve({ id: ID }) }));
    if (process.env.RENDER_OUT) { mkdirSync(process.env.RENDER_OUT, { recursive: true }); writeFileSync(join(process.env.RENDER_OUT, `groups-${name}.html`), out); }
    return { h: out, calls: supabase.calls };
  } finally { if (was === undefined) delete process.env.MAVS_FEATURES; else process.env.MAVS_FEATURES = was; }
}
const inbox = { my_messages: ok([]), my_groups: ok([{ id: ID, title: "Chicago Audio Crew", color: "#0f766e", photo: null, role: "creator", status: "active", muted: false, paused: false, closed: false, at: "2026-12-30T15:05:00Z", unread: 3 },
  { id: "22222222-2222-4222-8222-222222222222", title: "Warehouse", color: "#1d4ed8", photo: null, role: "member", status: "pending", muted: false, paused: false, closed: false, at: "2026-12-29T15:05:00Z", unread: 0 }]) };

test("switch off: Messages shows only announcements and never asks for groups", { skip }, async () => {
  const { h, calls } = await page("off", P.messages, inbox, { on: false });
  assert.doesNotMatch(h, /Groups|New group/); assert.ok(!calls.some((c) => c[1] === "my_groups"));
  await assert.rejects(page("x", P.chat, {}, { on: false }), /redirect\(\/messages\)/);
  await assert.rejects(page("x", P.settings, {}, { on: false }), /redirect\(\/messages\)/);
});
test("Messages: groups with unread counts; a request waits without a link into the group", { skip }, async () => {
  const { h } = await page("inbox", P.messages, inbox);
  assert.match(h, /3 new/); assert.match(h, /Waiting for approval/); assert.match(h, new RegExp(`href="/messages/groups/${ID}"`)); assert.doesNotMatch(h, /href="\/messages\/groups\/2222/);
  const closed = await page("closed", P.messages, { my_messages: ok([]), my_groups: { data: null, error: { message: "Groups are turned off right now" } } });
  assert.doesNotMatch(closed.h, /New group/); assert.match(closed.h, /Announcements/);
});
test("chat: text is escaped, deleted messages keep their place, and the message bar shows only to people who can text", { skip }, async () => {
  const rpc = (g) => ({ my_group: ok(g), my_group_messages: ok(MSGS) });
  const a = (await page("chat", P.chat, rpc(group()))).h;
  assert.match(a, /7 AM &lt;b&gt;/); assert.match(a, /Message deleted/); assert.equal((a.match(/aria-label="Options for message/g) ?? []).length, 2, "none on the deleted one"); assert.match(a, /group-composer/);
  const m = (await page("chat-member", P.chat, rpc(member({ may_post: false })))).h;
  assert.doesNotMatch(m, /group-composer/); assert.match(m, /Only some members can text/);
});
test("who sees Delete: your own; anyone's for the creator; anyone's but the creator's for a sub admin", { skip }, () => {
  const can = (role, author, mine = false) => lib.canDelete({ role }, { author, mine }, "u1");
  assert.ok(can("member", "u3", true)); assert.ok(!can("member", "u2")); assert.ok(can("creator", "u2")); assert.ok(can("admin", "u3")); assert.ok(!can("admin", "u1"));
});
test("settings: creator gets everything, sub admin only members, member neither", { skip }, async () => {
  const c = (await page("settings", P.settings, { my_group: ok(group()) })).h;
  for (const t of ["Group settings", "Who can text", "Who can add photos", "Who can join", "Make sub admin", "Remove as sub admin", "Allow texting", "Let back in", "Approve", "Replace link", "Close group"]) assert.ok(c.includes(t), t);
  assert.ok(c.includes(`/g/${TOKEN}`)); assert.match(c, /<option>Spam<\/option>/);
  const a = (await page("settings-admin", P.settings, { my_group: ok(group({ role: "admin" })) }, { uid: "u2" })).h;
  for (const t of ["Group settings", "Make sub admin", "Replace link", "Allow texting", "Close group"]) assert.ok(!a.includes(t), t);
  assert.match(a, /Approve/); assert.match(a, /Remove Alex Kim/); assert.doesNotMatch(a, /Remove Jordan Reyes/);
  const m = (await page("settings-member", P.settings, { my_group: ok(member()) }, { uid: "u3" })).h;
  assert.doesNotMatch(m, /Group link|Approve|Remove|Group settings/); assert.match(m, /Leave group/);
});
test("new group page offers the same colors the database accepts", { skip }, async () => {
  assert.equal(((await page("new", P.fresh, {})).h.match(/type="radio"/g) ?? []).length, lib.COLORS.length);
  const sql = read("supabase/migrations/20270101130001_message_groups.sql").match(/color in \(([^)]+)\)/)[1];
  assert.deepEqual(sql.match(/#[0-9a-f]{6}/g), lib.COLORS.map((c) => c[0]));
});
test("Super Admin form: numbers, switches, reasons; a blank ad share stays undecided", { skip }, () => {
  const f = new FormData(); for (const [k, v] of Object.entries({ open: "1", fee_pct: "15", ad_share_pct: "", processing_paid_by: "creator", reasons: "Spam\n\n Other " })) f.set(k, v);
  const r = lib.rulesFromForm(f);
  assert.equal(r.open, true); assert.equal(r.photos, false); assert.ok(!("always_approve" in r), "approval is the creator's choice"); assert.equal(r.fee_pct, 15); assert.equal(r.ad_share_pct, null); assert.deepEqual(r.reasons, ["Spam", "Other"]);
});
test("link: only well-formed tokens, httpOnly cookie, no joining on open", { skip }, () => {
  assert.ok(lib.isToken(TOKEN)); for (const t of ["", "../x", "A".repeat(64), "a".repeat(63)]) assert.ok(!lib.isToken(t));
  const r = read("src/app/g/[token]/route.ts"); assert.match(r, /httpOnly: true/); assert.doesNotMatch(r, /\.rpc\(/);
  const p = read("src/proxy.ts"); assert.match(p, /"\/g\/"/); assert.match(p, /path === "\/" && featureOn\(GROUPS_FLAG\)/);
});
test("migration: ships off, new tables only, money settings are only stored", () => {
  const sql = read("supabase/migrations/20270101130001_message_groups.sql"); const top = sql.replace(/--.*$/gm, "").replace(/\$\$[\s\S]*?\$\$/g, "");
  assert.match(sql, /open boolean not null default false/); assert.match(sql, /fee_pct numeric\(5,2\) not null default 15/); assert.match(sql, /processing_paid_by text not null default 'creator'/);
  assert.ok([...top.matchAll(/(?:create|alter) table (\S+)/g)].every((m) => m[1].startsWith("public.msg_group"))); assert.doesNotMatch(top, /\b(drop|truncate|delete from|update public)\b/i); assert.doesNotMatch(top, /create or replace/i);
});
// The API's database role refuses "update" or "delete" without a where clause; plain PostgreSQL in the DB test doesn't.
test("every update and delete in the live group functions has a where clause", () => {
  const body = (f) => read(`supabase/migrations/${f}.sql`).replace(/--.*$/gm, "");
  const first = body("20270101130001_message_groups"); const at = first.indexOf("create function public.admin_group_rules_save");
  const live = first.slice(0, at) + first.slice(first.indexOf("end $$;", at)) + body("20270101132358_message_groups_rules_save_fix");
  const found = [...live.matchAll(/(?<!do |for )\b(?:update public\.|delete from )[^;]*;/g)].map((m) => m[0]);
  assert.equal(found.length, 18); for (const q of found) assert.match(q, /\bwhere\b/, q.slice(0, 80));
});
