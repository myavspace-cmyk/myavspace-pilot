import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadPersonPhotos } from "../../src/lib/person-photos.ts";

test("profile photos are batched, deduplicated and limited to requested IDs", async () => {
  const calls = [];
  const sb = { from(table) { assert.equal(table, "profiles"); return { select(fields) {
    assert.equal(fields, "id, avatar_path, avatar_pos");
    return { async in(column, ids) {
      calls.push(ids);
      assert.equal(column, "id");
      return { data: [...ids.map(id => ({ id, avatar_path: id + "/photo.png", avatar_pos: "50% 50%" })), { id: "unrequested", avatar_path: "x" }], error: null };
    } };
  } }; } };
  const ids = Array.from({ length: 103 }, (_, i) => String(i));
  const photos = await loadPersonPhotos(sb, [...ids, ids[0]]);
  assert.deepEqual(calls.map(x => x.length), [100, 3]);
  assert.equal(photos.size, 103);
  assert.equal(photos.has("unrequested"), false);
});

test("listed photos use the scoped RPC and fail closed on errors", async () => {
  const calls = [];
  const sb = { async rpc(name, args) { calls.push([name, args]); return { data: null, error: { message: "unavailable" } }; } };
  assert.equal((await loadPersonPhotos(sb, ["a"], "directory")).size, 0);
  assert.equal((await loadPersonPhotos(sb, ["b"], "bulletin")).size, 0);
  assert.deepEqual(calls.map(c => [c[0], c[1].p_context]), [["listed_person_photos", "directory"], ["listed_person_photos", "bulletin"]]);
});

test("listed photo migration checks the existing directory and bulletin scopes", async () => {
  const sql = await readFile(new URL("../../supabase/migrations/20261226120000_listed_person_photos.sql", import.meta.url), "utf8");
  assert.match(sql, /auth\.uid\(\) is null/);
  assert.match(sql, /public\.people_names\(p_ids\)/);
  assert.match(sql, /p\.discoverable/);
  assert.match(sql, /o\.kind in \('labor', 'production'\)/);
  assert.match(sql, /revoke all on function public\.listed_person_photos\(uuid\[\], text\) from public, anon/);
});
