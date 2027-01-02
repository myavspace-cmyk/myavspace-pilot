import { normalizeEmailDesign, emailFrame, emailButton } from "./email-design.ts";
// Branded layout for MyAVSpace work, reminder, service and invoice emails. Shared by the send-email worker and the
// admin template preview (src/lib/transactional-email.ts re-exports it), so both show exactly the same email.
// Pure TypeScript: no Deno or Node APIs. Text is a small Markdown subset; no raw HTML is accepted.

export type EmailJob = {
  type: string; category: string; subject: string; body: string; button: string; link: string;
  unsub_token?: string | null; unsub_cat?: string | null; settings: Record<string, string | undefined>; design?: unknown;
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
  const support = s.support_email && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(s.support_email) ? ` · <a href="mailto:${esc(s.support_email!)}" style="color:#8a8496">${esc(s.support_email!)}</a>` : "";
  const d = normalizeEmailDesign(j.design);
  const content = d.blocks.map(b => {
    if (b.type === "message") return markdown(j.body, appUrl);
    if (b.type === "action") return emailButton(d, j.button, link);
    if (b.type === "heading") return `<p style="font-size:20px;font-weight:700;margin:0 0 16px">${esc(b.title)}</p>`;
    if (b.type === "text") return markdown(b.text, appUrl);
    if (b.type === "divider") return '<hr style="border:0;border-top:1px solid #b6b6b6;margin:16px 0">';
    if (b.type === "image" && b.url) return `<p style="margin:0 0 16px"><img src="${esc(b.url)}" alt="${esc(b.alt)}" style="width:100%;height:auto;border:0"></p>`;
    if (b.type === "card") return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border:1px solid #b6b6b6;padding:16px"><b>${esc(b.title)}</b>${markdown(b.text, appUrl)}</td></tr></table>`;
    if (b.type === "button" && b.url && b.label) return emailButton(d, b.label, absUrl(b.url, appUrl));
    return "";
  }).join("");
  const html = emailFrame(d, { appUrl, name, preheader: d.preheader || j.subject,
    content: content +
      (shared ? "" : `<p style="margin:0 0 20px;font-size:13px;color:${d.muted}">For your security, details like call sheets, contacts, rates and files stay in the app. Sign in to see them.</p>`),
    footer: `${esc(why)}${shared ? "" : ` <a href="${esc(appUrl)}/settings#messages" style="color:${d.muted}">Email preferences</a>`}` +
      `${unsub ? ` · <a href="${esc(unsub)}" style="color:${d.muted}">Unsubscribe</a>` : ""}` +
      `${support}${addr}`,
  });
  const blockText = d.blocks.map(b => {
    if (b.type === "message") return plain(j.body, appUrl);
    if (b.type === "action") return `${j.button}: ${link}`;
    if (b.type === "heading") return b.title;
    if (b.type === "text" || b.type === "card") return [b.title, plain(b.text, appUrl)].filter(Boolean).join("\n");
    if (b.type === "image") return b.alt;
    if (b.type === "button" && b.url && b.label) return `${b.label}: ${absUrl(b.url, appUrl)}`;
    return "";
  }).filter(Boolean).join("\n\n");
  const text = `${blockText}\n\n---\n${d.footerNote ? d.footerNote + "\n" : ""}${why}${shared ? "" : `\nEmail preferences: ${appUrl}/settings#messages`}${unsub ? `\nUnsubscribe: ${unsub}` : ""}${s.mailing_address ? `\n${s.mailing_address}` : ""}`;
  return { html, text, unsub };
}


