// Checks one group message before the group sees it (supabase/migrations/20270102041920_message_group_moderator.sql).
// Runs inside Supabase, where the service key lives; the website never holds it. Deploy with verify_jwt on.
//
// POST { message: <id> } with the author's own session. The database hands over the message only to its author, only
// while it's waiting, and decides what happens with the answer. Any failure leaves it waiting for a group admin.
//
// Secrets (Supabase Edge Function secrets only; never in the repo, Vercel or the browser):
//   OPENAI_API_KEY      required
//   GROUP_CHECK_MODEL   optional; the paid model for the Plus check (default gpt-6-luna)
// Logs never contain message text, photos, names or links.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { moderationRequest, plusRequest, readModeration, readPlus, type Job, type Verdict } from "../_shared/group-moderation.ts";

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function ask(path: string, body: unknown): Promise<unknown> {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://api.openai.com/v1/${path}`, { method: "POST", signal: AbortSignal.timeout(7000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("OPENAI_API_KEY")}` }, body: JSON.stringify(body) });
    if (r.ok) return await r.json();
    await r.body?.cancel();
    if (i > 0 || (r.status !== 429 && r.status < 500)) throw new Error(`${path} ${r.status}`);
    await new Promise((ok) => setTimeout(ok, 700));
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  const id = Number(((await req.json().catch(() => null)) as { message?: unknown } | null)?.message);
  if (!token || !Number.isSafeInteger(id) || id < 1) return json({ error: "Bad request" }, 400);
  if (!env("OPENAI_API_KEY")) return json({ state: "waiting", error: "OPENAI_API_KEY not set" }, 503);

  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user) return json({ error: "Sign in first" }, 401);
  const { data, error } = await admin.rpc("msg_mod_claim", { p_message: id, p_user: user.id });
  if (error) { console.error("claim failed", id); return json({ state: "waiting" }, 500); }
  const job = data as Job | null;
  if (!job) return json({ state: "gone" });

  let v: Verdict;
  try {
    let url: string | null = null;
    if (job.photo) {
      const { data: s } = await admin.storage.from("group-photos").createSignedUrl(job.photo, 120);
      if (!s?.signedUrl) throw new Error("photo unavailable");
      url = s.signedUrl;
    }
    v = readModeration(await ask("moderations", moderationRequest(job.body, url)));
  } catch (e) { console.error("check failed", id, (e as Error).message); return json({ state: "waiting" }); }
  // Plus is an extra on top of the safety check: if it fails, the message that passed the safety check still posts.
  if (v.verdict === "clean" && job.plus && job.body) {
    try { v = readPlus(await ask("responses", plusRequest(job, env("GROUP_CHECK_MODEL", "gpt-6-luna")))); } catch (e) { console.error("plus check failed", id, (e as Error).message); }
  }
  const { data: state, error: e2 } = await admin.rpc("msg_mod_result", { p_message: id, p_verdict: v.verdict, p_why: v.why });
  if (e2) { console.error("result failed", id); return json({ state: "waiting" }, 500); }
  return json({ state });
});
