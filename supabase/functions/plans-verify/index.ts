// Floor plan verifier (feature "floor_plans", ships off; NOT deployed). Invoked by the app server with the CALLER'S OWN
// session token, so no new shared secret exists. The function:
//   1. authenticates the caller from that token (auth.getUser), and never trusts an actor id from the request body;
//   2. reads the reservation and the stored object with the built-in service role (inside the function only);
//   3. checks the first 16 bytes against the declared type and the stored size against the reserved size;
//   4. records the object's immutable identity (storage id + eTag) through room_plan_mark_verified, which re-checks
//      the reservation, the actor's current edit rights, the flag and the object identity in one locked transaction.
// On a mismatch it marks the row rejected and deletes the object through the Storage API. PDFs are never rendered.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { planBytesOk } from "../_shared/sniff.ts";

const URL_ = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: who, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !who?.user) return json(401, { error: "Sign in first" });
  let plan = "";
  try { plan = String((await req.json())?.plan ?? ""); } catch { /* bad body */ }
  if (!UUID.test(plan)) return json(400, { error: "Bad request" });

  const { data: row, error } = await admin.from("room_plans").select("id, storage_path, mime, bytes, status, uploaded_by").eq("id", plan).maybeSingle();
  // Same answer for "not yours" and "missing" so reservations can't be probed.
  if (error || !row || row.uploaded_by !== who.user.id || row.status !== "pending") return json(404, { error: "Upload not found" });

  const folder = row.storage_path.split("/").slice(0, 2).join("/"), file = row.storage_path.split("/")[2];
  const { data: list } = await admin.storage.from("room-plans").list(folder, { search: file, limit: 2 });
  const obj = list?.find((o) => o.name === file);
  if (!obj?.id) return json(409, { error: "The file hasn't finished uploading." });

  // First 16 bytes only, via a 30-second signed URL used once inside the function.
  const { data: su } = await admin.storage.from("room-plans").createSignedUrl(row.storage_path, 30);
  const res = su?.signedUrl ? await fetch(su.signedUrl, { headers: { Range: "bytes=0-15" } }) : null;
  const head = res?.ok ? new Uint8Array(await res.arrayBuffer()).slice(0, 16) : new Uint8Array();
  const size = Number(obj.metadata?.size ?? -1), etag = String(obj.metadata?.eTag ?? "");
  if (!planBytesOk(head, row.mime) || size !== row.bytes || !etag) {
    await admin.rpc("room_plan_mark_rejected", { p_plan: plan, p_actor: who.user.id });
    await admin.storage.from("room-plans").remove([row.storage_path]);
    return json(422, { error: "That file isn't the type or size it claimed. Upload a PDF, PNG, JPEG or WebP." });
  }
  const { error: mv } = await admin.rpc("room_plan_mark_verified", { p_plan: plan, p_actor: who.user.id, p_object: obj.id, p_etag: etag, p_bytes: size });
  if (mv) return json(409, { error: "Couldn't verify the upload. Try again." });
  return json(200, { ok: true });
});
