// Resend delivery webhook: delivered, delayed, bounced, spam complaints, failures and Resend-side suppressions.
// Verifies the Svix signature with RESEND_WEBHOOK_SECRET (Supabase Edge Function secret), then hands the event to
// public.email_event (service role only), which updates the delivery log and the do-not-email list.
// Other event types (sent, opened, clicked...) are acknowledged and ignored. No email text is stored.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { svixVerify } from "../_shared/svix.ts";

const HANDLED = new Set(["email.delivered", "email.delivery_delayed", "email.bounced", "email.complained", "email.failed", "email.suppressed"]);
const env = (k: string) => Deno.env.get(k) ?? "";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const secret = env("RESEND_WEBHOOK_SECRET");
  if (!secret) return new Response("Webhook secret not set", { status: 503 });
  const body = await req.text();
  if (body.length > 256_000) return new Response("Too large", { status: 413 });
  const ok = await svixVerify(secret, {
    id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature"),
  }, body);
  if (!ok) return new Response("Invalid signature", { status: 401 });

  let evt: { type?: string; data?: Record<string, unknown> };
  try { evt = JSON.parse(body); } catch { return new Response("Bad JSON", { status: 400 }); }
  const type = String(evt.type ?? "");
  if (!HANDLED.has(type)) return Response.json({ ignored: type });

  const d = evt.data ?? {};
  const bounce = (d.bounce ?? {}) as Record<string, unknown>;
  const failed = (d.failed ?? {}) as Record<string, unknown>;
  const to = Array.isArray(d.to) ? d.to.map(String) : typeof d.to === "string" ? [d.to] : [];
  const detail = [bounce.message, bounce.subType, failed.reason].filter((x) => typeof x === "string" && x).join(" · ").slice(0, 500) || null;

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data, error } = await db.rpc("email_event", {
    p_event_id: req.headers.get("svix-id"), p_type: type, p_provider_id: typeof d.email_id === "string" ? d.email_id : null,
    p_to: to, p_detail: detail, p_bounce_type: typeof bounce.type === "string" ? bounce.type : null,
  });
  // A database error returns 500 so Resend retries the event later; duplicates are ignored by the database.
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ result: data });
});
