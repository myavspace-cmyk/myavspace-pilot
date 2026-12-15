// Show notes lost-update guard: a save is refused (nothing written) when the note changed since the form loaded,
// when the form carries no fingerprint, or when the current note can't be read; an unchanged note saves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeSupabase } from "./support/fake-supabase.mjs";
import { noteVersion } from "../../src/lib/note-version.ts";
let act = null; try { act = await import("../../src/app/history/actions.ts"); } catch (e) { if (process.env.CI) throw e; }
const skip = !act && !process.env.CI ? "TypeScript stubs not available here" : false;
const E = "11111111-1111-1111-1111-111111111111";
const NOTE = { went_well: "Smooth load-in", improve: "", remember: "Dock B", shared: false };
async function save(current, was) {
  const sb = fakeSupabase({ tables: { show_notes: current }, rpc: { save_show_note: { data: null, error: null } } });
  globalThis.__TEST_SESSION__ = { supabase: sb };
  const f = new FormData(); f.append("event", E); f.append("well", "New text"); if (was !== undefined) f.append("was", was);
  let to = ""; try { await act.saveNote(f); } catch (e) { to = decodeURIComponent(String(e.message)); }
  return { saved: sb.calls.some((c) => c[0] === "rpc" && c[1] === "save_show_note"), to };
}
test("notes: fingerprint stable; null and empty differ", () => {
  assert.equal(noteVersion(null), "none"); assert.notEqual(noteVersion({ went_well: "", improve: "", remember: "", shared: false }), "none");
  assert.equal(noteVersion(NOTE), noteVersion({ ...NOTE }));
});
test("notes: unchanged saves; changed elsewhere, missing fingerprint or unreadable current note -> refused, nothing written", { skip }, async () => {
  let r = await save({ data: NOTE, error: null }, noteVersion(NOTE)); assert.equal(r.saved, true);
  r = await save({ data: null, error: null }, "none"); assert.equal(r.saved, true, "first note");
  r = await save({ data: { ...NOTE, remember: "Edited on phone" }, error: null }, noteVersion(NOTE)); assert.equal(r.saved, false); assert.match(r.to, /changed in another tab/);
  r = await save({ data: NOTE, error: null }, "none"); assert.equal(r.saved, false, "form loaded empty but a note exists");
  r = await save({ data: NOTE, error: null }, undefined); assert.equal(r.saved, false); assert.match(r.to, /Reload/);
  r = await save({ data: null, error: { message: "x" } }, "none"); assert.equal(r.saved, false); assert.match(r.to, /Couldn't check/);
});
