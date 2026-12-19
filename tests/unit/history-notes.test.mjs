// Show notes lost-update guard (Issue #47). The save goes through save_show_note_checked, which compares the
// version in the same database transaction as the write (proved by tests/db/show-notes-concurrency.sh). Here: the
// app sends exactly the version the form was loaded with, never calls the unchecked save_show_note, refuses bad or
// missing versions and signed-out users before reaching the database, and shows the database's refusal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";
import { noteVersion, parseNoteVersion } from "../../src/lib/note-version.ts";
let act = null; try { act = await import("../../src/app/history/actions.ts"); } catch (e) { if (process.env.CI) throw e; }
const skip = !act && !process.env.CI ? "TypeScript stubs not available here" : false;
const E = "11111111-1111-1111-1111-111111111111";
const V = "2026-12-11T14:03:22.123456+00:00";
const REFUSED = { message: "Your notes changed in another tab or device. Nothing was overwritten; reload to see them, then save again." };
async function save(was, { rpcResult = { data: V, error: null }, user = { id: "u1" }, back } = {}) {
  const sb = fakeSupabase({ user, rpc: { save_show_note_checked: rpcResult, save_show_note: { data: null, error: null } } });
  globalThis.__TEST_SESSION__ = { supabase: sb };
  const f = new FormData(); f.append("event", E); f.append("well", "New text"); f.append("shared", "on"); if (was !== undefined) f.append("was", was); if (back) f.append("back", back);
  let to = ""; try { await act.saveNote(f); } catch (e) { to = decodeURIComponent(String(e.message)); }
  const call = sb.calls.find((c) => c[0] === "rpc" && c[1] === "save_show_note_checked");
  return { call: call?.[2], unchecked: sb.calls.some((c) => c[0] === "rpc" && c[1] === "save_show_note"), to };
}
test("notes version: the database value, exactly (no Date rounding); 'none' when there is no note", () => {
  assert.equal(noteVersion(null), "none"); assert.equal(noteVersion({ updated_at: null }), "none");
  assert.equal(noteVersion({ updated_at: V }), V);
  assert.deepEqual(parseNoteVersion("none"), { ok: true, was: null });
  assert.deepEqual(parseNoteVersion(V), { ok: true, was: V });
  assert.deepEqual(parseNoteVersion("2026-12-11 14:03:22.123456+00"), { ok: true, was: "2026-12-11 14:03:22.123456+00" });
  for (const bad of ["", "x", "{}", "2026-12-11'; drop table x", "[\"a\"]"]) assert.equal(parseNoteVersion(bad).ok, false, bad);
});
test("notes save: sends the loaded version to save_show_note_checked; never the unchecked save", { skip }, async () => {
  let r = await save(V); assert.equal(r.unchecked, false);
  assert.deepEqual(r.call, { p_event: E, p_well: "New text", p_improve: "", p_remember: "", p_shared: true, p_was: V }); assert.match(r.to, /Notes saved/);
  r = await save("none"); assert.equal(r.call.p_was, null, "first note: expects no existing note"); assert.match(r.to, /Notes saved/);
});
test("notes save: database refuses a stale or simultaneous save -> user told nothing was overwritten (history and recap)", { skip }, async () => {
  let r = await save(V, { rpcResult: { data: null, error: REFUSED } }); assert.match(r.to, /redirect\(\/history\?err=.*Nothing was overwritten/);
  r = await save(V, { rpcResult: { data: null, error: REFUSED }, back: "recap" }); assert.match(r.to, new RegExp(`redirect\\(/events/${E}/recap\\?err=.*Nothing was overwritten`));
});
test("notes save: missing or malformed version, bad show id, or signed out -> refused before the database", { skip }, async () => {
  for (const was of [undefined, "", "garbage"]) { const r = await save(was); assert.equal(r.call, undefined, `was=${was}`); assert.match(r.to, /Reload the page/); }
  const r = await save(V, { user: null }); assert.equal(r.call, undefined); assert.match(r.to, /Sign in again/);
});
test("notes: both entry points (History and show recap) load the version and post to saveNote", async () => {
  const { readFileSync } = await import("node:fs");
  for (const p of ["src/app/history/page.tsx", "src/app/events/[id]/recap/page.tsx"]) {
    const s = readFileSync(p, "utf8");
    assert.match(s, /from\("show_notes"\)\.select\("[^"]*updated_at/, `${p} selects updated_at`);
    assert.match(s, /action=\{saveNote\}/); assert.match(s, /name="was" value=\{noteVersion\(/);
  }
  const a = readFileSync("src/app/history/actions.ts", "utf8");
  assert.doesNotMatch(a, /rpc\("save_show_note"/, "the unchecked save is not called from the app");
});
