// MyAVSpace email worker. pg_cron (public.email_kick) calls this about once a minute while emails are waiting.
// It claims queued rows from public.email_outbox, renders the branded layout, sends through Resend with the row's
// idempotency key, and records the result. Secrets live only in Supabase Edge Function secrets:
//   RESEND_API_KEY, EMAIL_FROM, EMAIL_WORKER_SECRET, APP_URL (optional EMAIL_REPLY_TO).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { renderDesignedJob } from "../_shared/marketing-design.ts";
import { claimer } from "../_shared/email-claim.ts";

type Job = {
  id: number; key: string; to: string; type: string; category: string; subject: string; body: string; button: string; link: string;
  unsub_token: string | null; unsub_cat: string | null; settings: Record<string, string>; reply_to?: string | null;
};
// An invoice emailed to someone (public.invoice_share_send): often not a MyAVSpace member, and it's the sender's email.
const SHARED = (j: Job) => j.type === "invoice_share";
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
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const abs = (l: string) => (l.startsWith("https://") ? l : l.startsWith("/") && !l.startsWith("//") ? APP_URL + l : APP_URL + "/notifications");

// Same small Markdown subset the app uses (src/app/Markdown.tsx): paragraphs, bullets, **bold**, *italic*, [links](https://… or /…). No raw HTML.
function inline(t: string) {
  return esc(t)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\(((?:https:\/\/|\/)[^\s)]+)\)/g, (_m, txt, url) => `<a href="${esc(abs(url.replace(/&amp;/g, "&")))}" style="color:#7a12c9">${txt}</a>`);
}
function md(text: string) {
  return text.replace(/\r/g, "").split(/\n{2,}/).map((b) => {
    const lines = b.split("\n").filter((l) => l.trim());
    if (!lines.length) return "";
    if (lines.every((l) => /^\s*[-*]\s+/.test(l)))
      return `<ul style="margin:0 0 16px;padding-left:20px">${lines.map((l) => `<li style="margin:4px 0">${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("")}</ul>`;
    const h = /^#{1,3}\s+(.*)$/.exec(lines[0]);
    if (h && lines.length === 1) return `<p style="margin:0 0 12px;font-size:17px;font-weight:700">${inline(h[1])}</p>`;
    return `<p style="margin:0 0 16px">${lines.map(inline).join("<br>")}</p>`;
  }).join("");
}
const plain = (text: string) => text.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, t, u) => `${t} (${abs(u)})`);

function render(j: Job) {
  // Designed marketing emails (shared with the admin preview, so both render the same way).
  const designed = renderDesignedJob(j, APP_URL);
  if (designed) return designed;
  const name = j.settings.platform_name || "MyAVSpace";
  const link = abs(j.link);
  const unsub = j.unsub_token && j.unsub_cat ? `${APP_URL}/unsubscribe?t=${j.unsub_token}&c=${j.unsub_cat}` : null;
  const why = SHARED(j) ? "You're getting this because someone emailed you an invoice using " + name + ". Reply to this email to reach them."
    : j.category === "announcement" ? "You're getting this because you opted in to news and offers by email."
    : j.category === "reminder" ? "You're getting this reminder because of your bookings and shows on " + name + "."
    : "This is a service email about your " + name + " account or work. It can't be turned off.";
  const addr = j.settings.mailing_address ? `<br>${esc(j.settings.mailing_address)}` : "";
  const support = j.settings.support_email ? ` · <a href="mailto:${esc(j.settings.support_email)}" style="color:#8a8496">${esc(j.settings.support_email)}</a>` : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>${esc(j.subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f2f7;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden">${esc(j.subject)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2f7"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:#0d0b14;border-radius:6px 6px 0 0;padding:18px 24px">
<img src="${APP_URL}/brand-logo/header.png" alt="${esc(name)}" height="28" style="height:28px;width:auto;border:0;display:inline-block;vertical-align:middle">
<span style="font:700 17px/1 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#ece9f5;vertical-align:middle;margin-left:8px">${esc(name)}</span></td></tr>
<tr><td style="background:#ffffff;padding:28px 24px 8px;font:15px/1.55 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d1a24">
${md(j.body)}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="background:#7a12c9;border-radius:6px">
<a href="${esc(link)}" style="display:inline-block;padding:12px 22px;font:600 15px/1 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#ffffff;text-decoration:none">${esc(j.button)}</a></td></tr></table>
${SHARED(j) ? "" : `<p style="margin:0 0 20px;font-size:13px;color:#6b6575">For your security, details like call sheets, contacts, rates and files stay in the app. Sign in to see them.</p>`}
</td></tr>
<tr><td style="background:#ffffff;border-radius:0 0 6px 6px;border-top:1px solid #ece9f2;padding:16px 24px;font:12px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#8a8496">
${why}${SHARED(j) ? "" : ` <a href="${APP_URL}/settings#messages" style="color:#8a8496">Email preferences</a>`}${unsub ? ` · <a href="${unsub}" style="color:#8a8496">Unsubscribe</a>` : ""}${support}${addr}
</td></tr></table></td></tr></table></body></html>`;
  const text = `${plain(j.body)}\n\n${j.button}: ${link}\n\n---\n${why}${SHARED(j) ? "" : `\nEmail preferences: ${APP_URL}/settings#messages`}${unsub ? `\nUnsubscribe: ${unsub}` : ""}${j.settings.mailing_address ? `\n${j.settings.mailing_address}` : ""}`;
  return { html, text, unsub };
}

async function send(j: Job): Promise<{ ok: boolean; id?: string; error?: string; permanent?: boolean }> {
  const { html, text, unsub } = render(j);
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
      try { res = await send(j); }
      catch (e) { res = { ok: false, error: e instanceof Error ? e.message : "Email rendering failed", permanent: true }; }
      await db.rpc("email_mark", { p_id: j.id, p_ok: res.ok, p_provider_id: res.id ?? null, p_error: res.error ?? null, p_permanent: !!res.permanent });
      res.ok ? sent++ : failed++;
      await new Promise((r) => setTimeout(r, GAP_MS));
    }
  }
  // Anything claimed but not finished (budget hit mid-batch can't happen: we only stop between batches) is reclaimed after 10 minutes.
  return Response.json({ sent, failed });
});
