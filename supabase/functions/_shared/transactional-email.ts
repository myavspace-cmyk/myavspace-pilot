// Branded layout for MyAVSpace work, reminder, service and invoice emails. Shared by the send-email worker and the
// admin template preview (src/lib/transactional-email.ts re-exports it), so both show exactly the same email.
// Pure TypeScript: no Deno or Node APIs. Text is a small Markdown subset; no raw HTML is accepted.

export type EmailJob = {
  type: string; category: string; subject: string; body: string; button: string; link: string;
  unsub_token?: string | null; unsub_cat?: string | null; settings: Record<string, string | undefined>;
};

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Only https links and site paths; anything else goes to the notifications page.
export function absUrl(l: string, appUrl: string) {
  if (/^https:\/\/[^\s"<>@]+$/i.test(l)) return l;
  if (l.startsWith("/") && !l.startsWith("//") && !l.startsWith("/\\")) return appUrl + l;
  return appUrl + "/notifications";
}

// The worker renders invoice emails someone sent to an outside address differently (no member footer).
export const isShared = (j: Pick<EmailJob, "type">) => j.type === "invoice_share";

function inline(t: string, appUrl: string) {
  return esc(t)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\(((?:https:\/\/|\/)[^\s)]+)\)/g, (_m, txt, url) => `<a href="${esc(absUrl(url.replace(/&amp;/g, "&"), appUrl))}" style="color:#7a12c9">${txt}</a>`);
}
export function markdown(text: string, appUrl: string) {
  return text.replace(/\r/g, "").split(/\n{2,}/).map((b) => {
    const lines = b.split("\n").filter((l) => l.trim());
    if (!lines.length) return "";
    if (lines.every((l) => /^\s*[-*]\s+/.test(l)))
      return `<ul style="margin:0 0 16px;padding-left:20px">${lines.map((l) => `<li style="margin:4px 0">${inline(l.replace(/^\s*[-*]\s+/, ""), appUrl)}</li>`).join("")}</ul>`;
    const h = /^#{1,3}\s+(.*)$/.exec(lines[0]);
    if (h && lines.length === 1) return `<p style="margin:0 0 12px;font-size:17px;font-weight:700">${inline(h[1], appUrl)}</p>`;
    return `<p style="margin:0 0 16px">${lines.map((l) => inline(l, appUrl)).join("<br>")}</p>`;
  }).join("");
}
const plain = (text: string, appUrl: string) =>
  text.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, t, u) => `${t} (${absUrl(u, appUrl)})`);

// Same substitutions as public.email_fill in the database (keep the two in step).
export function fillTemplate(text: string, vars: Record<string, string | undefined>, first: string, platform: string) {
  return text
    .split("{{title}}").join(vars.title ?? "")
    .split("{{first_name}}").join(first || "there")
    .split("{{platform}}").join(platform || "MyAVSpace")
    .split("{{inviter}}").join(vars.inviter ?? "A company")
    .split("{{org}}").join(vars.org ?? "their company")
    .split("{{amount}}").join(vars.amount ?? "")
    .split("{{due}}").join(vars.due ?? "")
    .split("{{items}}").join(vars.items ?? "");
}

export function renderTransactional(j: EmailJob, appUrl: string) {
  const s = j.settings ?? {};
  const name = s.platform_name || "MyAVSpace";
  const link = absUrl(j.link || "/notifications", appUrl);
  const unsub = j.unsub_token && j.unsub_cat ? `${appUrl}/unsubscribe?t=${encodeURIComponent(j.unsub_token)}&c=${encodeURIComponent(j.unsub_cat)}` : null;
  const shared = isShared(j);
  const why = shared ? "You're getting this because someone emailed you an invoice using " + name + ". Reply to this email to reach them."
    : j.type === "daily_digest" ? "You're getting one daily summary because you chose it in your " + name + " email preferences."
    : j.category === "announcement" ? "You're getting this because you opted in to news and offers by email."
    : j.category === "reminder" ? "You're getting this reminder because of your bookings and shows on " + name + "."
    : "This is a service email about your " + name + " account or work. It can't be turned off.";
  const addr = s.mailing_address ? `<br>${esc(s.mailing_address)}` : "";
  const support = s.support_email ? ` · <a href="mailto:${esc(s.support_email)}" style="color:#8a8496">${esc(s.support_email)}</a>` : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>${esc(j.subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f2f7;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden">${esc(j.subject)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2f7"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:#0d0b14;border-radius:6px 6px 0 0;padding:18px 24px">
<img src="${appUrl}/brand-logo/header.png" alt="${esc(name)}" height="28" style="height:28px;width:auto;border:0;display:inline-block;vertical-align:middle">
<span style="font:700 17px/1 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#ece9f5;vertical-align:middle;margin-left:8px">${esc(name)}</span></td></tr>
<tr><td style="background:#ffffff;padding:28px 24px 8px;font:15px/1.55 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d1a24">
${markdown(j.body, appUrl)}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="background:#7a12c9;border-radius:6px">
<a href="${esc(link)}" style="display:inline-block;padding:12px 22px;font:600 15px/1 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#ffffff;text-decoration:none">${esc(j.button)}</a></td></tr></table>
${shared ? "" : `<p style="margin:0 0 20px;font-size:13px;color:#6b6575">For your security, details like call sheets, contacts, rates and files stay in the app. Sign in to see them.</p>`}
</td></tr>
<tr><td style="background:#ffffff;border-radius:0 0 6px 6px;border-top:1px solid #ece9f2;padding:16px 24px;font:12px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#8a8496">
${why}${shared ? "" : ` <a href="${appUrl}/settings#messages" style="color:#8a8496">Email preferences</a>`}${unsub ? ` · <a href="${esc(unsub)}" style="color:#8a8496">Unsubscribe</a>` : ""}${support}${addr}
</td></tr></table></td></tr></table></body></html>`;
  const text = `${plain(j.body, appUrl)}\n\n${j.button}: ${link}\n\n---\n${why}${shared ? "" : `\nEmail preferences: ${appUrl}/settings#messages`}${unsub ? `\nUnsubscribe: ${unsub}` : ""}${s.mailing_address ? `\n${s.mailing_address}` : ""}`;
  return { html, text, unsub };
}
