// MyAVSpace email worker. pg_cron (public.email_kick) calls this about once a minute while emails are waiting.
// It claims queued rows from public.email_outbox, renders the branded layout, sends through Resend with the row's
// idempotency key, and records the result. Secrets live only in Supabase Edge Function secrets:
//   RESEND_API_KEY, EMAIL_FROM, EMAIL_WORKER_SECRET, APP_URL (optional EMAIL_REPLY_TO).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { renderDesignedJob } from "../_shared/marketing-design.ts";
import { claimer } from "../_shared/email-claim.ts";
import { isShared, renderTransactional, type EmailJob } from "../_shared/transactional-email.ts";

type Job = EmailJob & { id: number; key: string; to: string; reply_to?: string | null; unsub_token: string | null; unsub_cat: string | null; settings: Record<string, string> };
// An invoice emailed to someone (public.invoice_share_send): often not a MyAVSpace member, and it's the sender's email.
const SHARED = (j: Job) => isShared(j);
const EMAIL_RE = /^[^\s@<>",;]{1,64}@[^\s@<>",;]{1,190}\.[a-z]{2,}$/i;

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const APP_URL = env("APP_URL", "https://myavspace-pilot.vercel.app").replace(/\/+$/, "");
const BUDGET_MS = 40_000;
const GAP_MS = 600; // stay under Resend's default 2 requests/second

function sameSecret(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

function render(j: Job, designs: Record<string, unknown>, override?: unknown) {
  // Designed marketing emails (shared with the admin preview, so both render the same way).
  const designed = override ? null : renderDesignedJob(j, APP_URL, designs.global);
  if (designed) return designed;
  // Everything else: the branded layout, shared with the admin template preview (_shared/transactional-email.ts).
  return renderTransactional({ ...j, design: override ?? designs[j.type] ?? designs.global }, APP_URL);
}

async function send(j: Job, designs: Record<string, unknown>, override?: unknown): Promise<{ ok: boolean; id?: string; error?: string; permanent?: boolean }> {
  const { html, text, unsub } = render(j, designs, override);
  const headers: Record<string, string> = {};
  if (unsub) {
    headers["List-Unsubscribe"] = `<${APP_URL}/api/unsubscribe?t=${j.unsub_token}&c=${j.unsub_cat}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  const payload: Record<string, unknown> = {
    from: env("EMAIL_FROM"), to: [j.to], subject: j.subject.slice(0, 200), html, text, headers,
    tags: [{ name: "type", value: j.type.replace(/[^a-zA-Z0-9_-]/g, "_") }],
  };
  // Invoice emails: replies go to the person who sent the invoice (set by the database, from their own account).
  if (SHARED(j) && j.reply_to && EMAIL_RE.test(j.reply_to)) payload.reply_to = j.reply_to;
  else if (env("EMAIL_REPLY_TO")) payload.reply_to = env("EMAIL_REPLY_TO");
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json", "Idempotency-Key": j.key.slice(0, 256) },
      body: JSON.stringify(payload),
    });
    const body = await r.json().catch(() => ({}));
    if (r.ok) return { ok: true, id: body?.id };
    const msg = `${r.status} ${body?.name ?? ""} ${body?.message ?? ""}`.trim();
    // 409 (idempotency in flight), 429 (rate limit) and 5xx are worth retrying; other 4xx (bad address, unverified domain...) aren't.
    return { ok: false, error: msg, permanent: r.status >= 400 && r.status < 500 && r.status !== 409 && r.status !== 429 };
  } catch (e) {
    return { ok: false, error: `Network error: ${(e as Error).message}` };
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!sameSecret(req.headers.get("x-worker-secret") ?? "", env("EMAIL_WORKER_SECRET"))) return new Response("Unauthorized", { status: 401 });
  if (!env("RESEND_API_KEY") || !env("EMAIL_FROM")) return Response.json({ error: "RESEND_API_KEY / EMAIL_FROM not set" }, { status: 503 });

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  // Require the design migration before deploying this worker. Never silently send with stale styling.
  const { data: designData, error: designError } = await db.rpc("email_design_worker");
  if (designError) return Response.json({ error: "Email design settings unavailable" }, { status: 503 });
  const designs = (designData ?? {}) as Record<string, unknown>;
  const started = Date.now();
  let sent = 0, failed = 0;
  const claim = claimer((fn, args) => db.rpc(fn, args), 10);
  while (Date.now() - started < BUDGET_MS) {
    const { data, error } = await claim();
    if (error) return Response.json({ error: error.message, sent, failed }, { status: 500 });
    const jobs = (data ?? []) as Job[];
    if (!jobs.length) break;
    for (const j of jobs) {
      let res: Awaited<ReturnType<typeof send>>;
      try {
        let override: unknown;
        if (j.key.startsWith("studio-test:")) {
          const { data: design, error: testError } = await db.rpc("email_studio_test_design", { p_key: j.key });
          if (testError || !design) throw new Error("Studio test design unavailable");
          override = design;
        }
        res = await send(j, designs, override);
      }
      catch (e) { res = { ok: false, error: e instanceof Error ? e.message : "Email rendering failed", permanent: true }; }
      await db.rpc("email_mark", { p_id: j.id, p_ok: res.ok, p_provider_id: res.id ?? null, p_error: res.error ?? null, p_permanent: !!res.permanent });
      res.ok ? sent++ : failed++;
      await new Promise((r) => setTimeout(r, GAP_MS));
    }
  }
  // Anything claimed but not finished (budget hit mid-batch can't happen: we only stop between batches) is reclaimed after 10 minutes.
  return Response.json({ sent, failed });
});


