// Group chat room: rows, days, quotes, reactions, backgrounds. Renders the real pages with fictional data.
// The database side is tested in tests/db/message-group-look/run.sh.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeSupabase } from "./support/fake-supabase.mjs";

const P = {}; let render, lib, loadError = null;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  lib = await import("../../src/lib/groups.ts");
  for (const [k, f] of Object.entries({ chat: "page.tsx", settings: "settings/page.tsx" })) P[k] = (await import(`../../src/app/messages/groups/[id]/${f}`)).default;
} catch (e) { loadError = e; }
if (loadError && process.env.CI) throw loadError;
const skip = loadError ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
const ok = (data) => ({ data, error: null }); const ID = "11111111-1111-4111-8111-111111111111";
const who = (id, name, role = "member") => ({ id, name, avatar_path: null, avatar_pos: null, role, status: "active", can_post: false, can_photo: false, reason: null });
const group = (x = {}) => ({ id: ID, title: "Chicago Audio Crew", details: "", color: "#6d28d9", photo: null, backdrop: "group", backdrop_photo: null, role: "creator", join_mode: "link", always_approve: false, post_mode: "everyone", photo_mode: "everyone", paused: false, pause_reason: null, closed: false, photos_allowed: true,
  may_post: true, may_photo: true, max_message: 2000, max_members: 500, muted: false, ai_mod: true, ai_available: true, to_review: 0, invite: { token: "a".repeat(64), on: true }, reasons: ["Spam", "Other"], people: [who("u1", "Jordan Reyes", "creator"), who("u2", "Sam Okafor", "admin"), who("u3", "Alex Kim")], ...x });
const NAMES = { u1: "Jordan Reyes", u2: "Sam Okafor", u3: "Alex Kim" };
const m = (id, author, at, body, x = {}) => ({ id, author, name: NAMES[author], at, deleted: false, mine: author === "u1", state: "posted", care: false, body, photo: null, avatar_path: null, avatar_pos: null, reply: null, reactions: [], ...x });
const LIST = [m(1, "u2", "2026-12-31T22:00:00Z", "Load-in moved to 7 AM. Dock 4, not Dock 2.", { reactions: [{ emoji: "thumbs", n: 3, mine: true }, { emoji: "done", n: 1, mine: false }] }), m(2, "u2", "2026-12-31T22:01:00Z", "Bring your own headlamp, the dock lights are out."),
  m(3, "u3", "2027-01-01T14:00:00Z", "Is the RF rack already on site?"), m(4, "u1", "2027-01-01T14:03:00Z", "Yes, it came in last night.", { reply: { id: 3, gone: false, name: "Alex Kim", body: "Is the RF rack already on site?", photo: false } }),
  m(5, "u1", "2027-01-01T14:04:00Z", "FOH position", { photo: `${ID}/u1/p.jpg` }), m(6, "u3", "2027-01-01T14:10:00Z", "Perfect, thank you!", { reactions: [{ emoji: "love", n: 1, mine: false }] })];
async function page(name, g, list = [], file) {
  const was = process.env.MAVS_FEATURES; process.env.MAVS_FEATURES = "message_groups";
  try {
    globalThis.__TEST_SESSION__ = { supabase: fakeSupabase({ rpc: { my_group: ok(g), my_group_messages: ok(list) } }), user: { id: "u1" }, profile: { id: "u1", full_name: "Jordan Reyes" }, memberships: [], membershipsError: false, isFreelancer: true, freelancerOf: [] };
    const out = render(await P[name]({ searchParams: Promise.resolve({}), params: Promise.resolve({ id: ID }) }));
    if (process.env.RENDER_OUT) { mkdirSync(process.env.RENDER_OUT, { recursive: true }); writeFileSync(join(process.env.RENDER_OUT, `look-${file ?? name}.html`), out); }
    return out;
  } finally { if (was === undefined) delete process.env.MAVS_FEATURES; else process.env.MAVS_FEATURES = was; }
}
test("rows: days in Eastern time, and a run of messages shows its author once", { skip }, () => {
  const r = lib.chatRows(LIST, new Map([[`${ID}/u1/p.jpg`, "https://signed.test/p"]]), new Date("2027-01-01T20:00:00Z"));
  assert.deepEqual(r.map((x) => x.day ?? ""), ["Yesterday", "", "Today", "", "", ""]); assert.deepEqual(r.map((x) => x.first), [true, false, true, true, false, true]);
  assert.equal(r[0].time.replace(/\s/g, " "), "5:00 PM"); assert.equal(r[4].url, "https://signed.test/p");
  assert.equal(lib.chatRows([m(1, "u1", "2027-01-01T04:30:00Z", "x")], new Map(), new Date("2027-01-01T20:00:00Z"))[0].day, "Yesterday", "11:30 PM the night before");
});
test("chat: photos of people, quotes, reactions, background and a labeled message bar", { skip }, async () => {
  const h = await page("chat", group(), LIST);
  assert.match(h, /data-backdrop="group"/); assert.equal((h.match(/class="cm-name"/g) ?? []).length, 3); assert.match(h, /class="cm-quote"/); assert.match(h, /aria-pressed="true"[^>]*aria-label="Thumbs up: 3"/);
  assert.match(h, /aria-label="Open photo from you"/); assert.match(h, /aria-label="Send"/); assert.match(h, /aria-label="Add photo"/); assert.match(h, /aria-label="Back to Messages"/); assert.doesNotMatch(h, /<summary>More/);
});
test("a quote of something you can't see says nothing about it", { skip }, async () => {
  const h = await page("chat", group(), [m(9, "u3", "2027-01-01T14:00:00Z", "ok", { reply: { id: 2, gone: true, name: "Sam Okafor", body: "hidden text", photo: false } })], "gone");
  assert.match(h, /Earlier message/); assert.doesNotMatch(h, /hidden text|Sam Okafor/);
});
test("before the database update: the chat still works, without reactions or the background picker", { skip }, async () => {
  const old = LIST.map(({ reply, reactions, avatar_path, avatar_pos, ...x }) => x); const g = group({ backdrop: undefined, backdrop_photo: undefined });
  const h = await page("chat", g, old, "old"); assert.match(h, /data-backdrop="plain"/); assert.doesNotMatch(h, /class="cm-re"/); assert.match(h, /group-composer/);
  assert.doesNotMatch(await page("settings", g, [], "old-settings"), /name="backdrop"/);
});
test("settings: only the creator picks the background; lists match the database", { skip }, async () => {
  assert.equal(((await page("settings", group())).match(/name="backdrop"/g) ?? []).length, lib.BACKDROPS.length); assert.doesNotMatch(await page("settings", group({ role: "admin" }), [], "a"), /name="backdrop"/);
  const sql = readFileSync("supabase/migrations/20270102052547_message_group_look.sql", "utf8"); const list = (re) => sql.match(re)[1].split(",").map((x) => x.trim().slice(1, -1));
  assert.deepEqual(list(/emoji in \(([^)]+)\)/), lib.MIC.map((x) => x[0])); assert.deepEqual(list(/backdrop in \(([^)]+)\)/), [...lib.BACKDROPS.map((b) => b[0]), "photo"]);
});
test("every reaction has its picture, and nothing extra ships", { skip }, () => {
  assert.deepEqual(readdirSync("public/assistants/mic").sort(), lib.MIC.map((x) => `${x[0]}.webp`).sort()); assert.equal(lib.MIC.length, 30);
});
test("migration: every update and delete has a where clause", () => {
  const sql = readFileSync("supabase/migrations/20270102052547_message_group_look.sql", "utf8").replace(/--.*$/gm, "");
  for (const x of sql.matchAll(/(?<!do |for |on )\b(?:update public\.|delete from )[^;]*;/g)) assert.match(x[0], /\bwhere\b/, x[0].slice(0, 80));
});
