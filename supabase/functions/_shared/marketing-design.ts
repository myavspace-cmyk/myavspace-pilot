import { normalizeEmailDesign, emailFont, type EmailDesign } from "./email-design.ts";
// Shared by the admin preview and the email worker. No arbitrary HTML is accepted.
export const DESIGN_PREFIX = "MAVS-MARKETING-DESIGN-V1\n";
export type Section = { heading: string; text: string; url: string; label: string };
export type MarketingDesign = {
  accent: string; header: string; background: string; text: string;
  headline: string; intro: string; banner: string; bannerAlt: string;
  // Preview text: the short line inbox apps show next to the subject. Empty = the subject is used.
  preheader?: string;
  sections: Section[]; footer: string;
};
export const emptySection = (): Section => ({ heading: "", text: "", url: "", label: "" });
export const presets: Record<string, { label: string; design: MarketingDesign }> = {
  weekly: { label: "Weekly newsletter", design: { accent: "#8208c9", header: "#100b19", background: "#f3eff8", text: "#21192b",
    headline: "MyAVSpace Weekly", intro: "Your weekly update from the live events community.", banner: "", bannerAlt: "", preheader: "",
    sections: [{ heading: "This week", text: "Share the latest news and updates.", url: "", label: "" }], footer: "" } },
  gigs: { label: "Gig spotlight", design: { accent: "#8208c9", header: "#100b19", background: "#f3eff8", text: "#21192b",
    headline: "Opportunity spotlight", intro: "Explore the latest opportunities on MyAVSpace.", banner: "", bannerAlt: "", preheader: "",
    sections: [{ heading: "Featured opportunity", text: "Add your opportunity details here.", url: "", label: "" }], footer: "" } },
  launch: { label: "Feature launch", design: { accent: "#8208c9", header: "#100b19", background: "#f3eff8", text: "#21192b",
    headline: "What's new on MyAVSpace", intro: "Discover our latest feature.", banner: "", bannerAlt: "", preheader: "",
    sections: [{ heading: "What you can do", text: "Describe the feature and its benefits.", url: "", label: "" }], footer: "" } },
  company: { label: "Company spotlight", design: { accent: "#8208c9", header: "#100b19", background: "#f3eff8", text: "#21192b",
    headline: "Company spotlight", intro: "Meet a company in the MyAVSpace network.", banner: "", bannerAlt: "", preheader: "",
    sections: [{ heading: "Featured company", text: "Introduce the company and its services.", url: "", label: "" }], footer: "" } },
  upgrade: { label: "Membership promotion", design: { accent: "#8208c9", header: "#100b19", background: "#f3eff8", text: "#21192b",
    headline: "Explore membership options", intro: "Learn about the benefits available on MyAVSpace.", banner: "", bannerAlt: "", preheader: "",
    sections: [{ heading: "Membership benefits", text: "Describe the plan and its benefits.", url: "", label: "" }], footer: "" } },
};
export const isDesignBody = (body: string) => body.startsWith(DESIGN_PREFIX);
export function safeLink(value: string, image = false): string {
  const s = value.trim();
  if (!s || /[\u0000-\u0020\\]/.test(s)) return "";
  if (!image && s.startsWith("/") && !s.startsWith("//")) return s;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch { return ""; }
}
const color = (s: unknown, fallback: string) => typeof s === "string" && /^#[0-9a-f]{6}$/i.test(s) ? s : fallback;
const str = (s: unknown, max: number) => typeof s === "string" ? s.slice(0, max) : "";
export function normalizeDesign(value: unknown): MarketingDesign {
  const d = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    accent: color(d.accent, "#8208c9"), header: color(d.header, "#100b19"),
    background: color(d.background, "#f3eff8"), text: color(d.text, "#21192b"),
    headline: str(d.headline, 160), intro: str(d.intro, 2000), preheader: str(d.preheader, 150),
    banner: safeLink(str(d.banner, 1500), true), bannerAlt: str(d.bannerAlt, 200),
    sections: (Array.isArray(d.sections) ? d.sections : []).slice(0, 6).map((raw) => {
      const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      return { heading: str(s.heading, 160), text: str(s.text, 3000), url: safeLink(str(s.url, 1500)), label: str(s.label, 40) };
    }),
    footer: str(d.footer, 1000),
  };
}
export function encodeDesign(design: MarketingDesign): string {
  const bytes = new TextEncoder().encode(JSON.stringify(normalizeDesign(design)));
  const encoded = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
  // The final token is filled by the existing email queue for each recipient.
  return DESIGN_PREFIX + encoded + "\n{{first_name}}";
}
export function decodeDesign(body: string): MarketingDesign | null {
  if (!isDesignBody(body) || body.length > 20000) return null;
  try {
    const encoded = body.slice(DESIGN_PREFIX.length).split("\n")[0];
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const raw = JSON.parse(new TextDecoder().decode(bytes));
    if (!raw || typeof raw.headline !== "string" || !Array.isArray(raw.sections)) return null;
    return normalizeDesign(raw);
  } catch { return null; }
}
// Invisible spacing after the preview text so inbox apps don't pull body text into the preview line.
const PREHEADER_PAD = "&#847;&zwnj;&nbsp;".repeat(40);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
type RenderOptions = { appUrl: string; subject: string; button: string; link: string; name: string; first?: string; unsubscribe?: string | null; address?: string; support?: string; appearance?: unknown };
export function renderMarketing(raw: MarketingDesign, o: RenderOptions): { html: string; text: string } {
  const d = normalizeDesign(raw);
  const appearance: EmailDesign | null = o.appearance ? normalizeEmailDesign(o.appearance) : null;
  const base = safeLink(o.appUrl, true).replace(/\/$/, "") || "https://myavspace.app";
  const absolute = (url: string) => { const s = safeLink(url); return s.startsWith("/") ? base + s : s; };
  const banner = d.banner || appearance?.bannerUrl || "";
  const bannerAlt = d.banner ? d.bannerAlt : appearance?.bannerAlt || "";
  const primary = absolute(o.link) || base + "/messages";
  const unsub = absolute(o.unsubscribe || "");
  const fill = (s: string) => s.replace(/\{\{first_name\}\}/g, () => o.first || "there");
  const para = (s: string) => esc(fill(s)).replace(/\r/g, "").replace(/\n/g, "<br>");
  const action = (label: string, url: string) => '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:16px 0"><tr><td style="background:' + d.accent + ';border-radius:6px"><a href="' + esc(url) + '" style="display:inline-block;padding:12px 20px;color:#ffffff;text-decoration:none;font-weight:700">' + esc(fill(label)) + '</a></td></tr></table>';
  const sections = d.sections.map((s) => '<tr><td style="background:#ffffff;padding:20px 24px;border-top:1px solid #e8e3ed;color:' + d.text + ';font:15px/1.55 ' + (appearance ? emailFont(appearance) : "Arial,sans-serif") + '">' +
    (s.heading ? '<h2 style="font-size:20px;margin:0 0 8px">' + para(s.heading) + '</h2>' : "") +
    (s.text ? '<p style="margin:0">' + para(s.text) + '</p>' : "") +
    (s.url && s.label ? action(s.label, absolute(s.url)) : "") + '</td></tr>').join("");
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(o.subject) + '</title></head>' +
    '<body style="margin:0;padding:0;background:' + d.background + ';-webkit-text-size-adjust:100%"><div style="display:none;max-height:0;overflow:hidden;mso-hide:all">' + esc(fill(d.preheader || o.subject)) + PREHEADER_PAD + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + d.background + '"><tr><td align="center" style="padding:20px 10px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:' + (appearance?.width || 600) + 'px"><tr><td style="background:' + d.header + ';padding:18px 24px;color:#ffffff;font:700 17px Arial,sans-serif">' +
    '<img src="' + esc(appearance?.logoUrl || base + "/brand-logo/header.png") + '" alt="" height="' + (appearance?.logoSize || 28) + '" style="width:auto;vertical-align:middle;border:0">' + (appearance?.showName === false ? "" : " &nbsp;" + esc(o.name)) + '</td></tr>' +
    '<tr><td style="background:' + d.accent + ';padding:28px 24px;color:#ffffff;font:700 28px/1.2 Arial,sans-serif">' + para(d.headline) + '</td></tr>' +
    (banner ? '<tr><td><img src="' + esc(banner) + '" alt="' + esc(bannerAlt) + '" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>' : "") +
    '<tr><td style="background:#ffffff;padding:24px;color:' + d.text + ';font:15px/1.55 Arial,sans-serif"><p style="margin:0">' + para(d.intro) + '</p>' +
    action(o.button || "Open MyAVSpace", primary) + '</td></tr>' + sections +
    '<tr><td style="background:#ffffff;border-top:1px solid #e8e3ed;padding:18px 24px;color:#625a6c;font:12px/1.5 Arial,sans-serif">' +
    (appearance?.footerNote ? para(appearance.footerNote) + '<br>' : "") + (d.footer ? para(d.footer) + '<br>' : "") + 'You are receiving this because you opted in to news and offers. ' +
    '<a href="' + esc(base + "/settings#messages") + '">Email preferences</a>' +
    (unsub ? ' · <a href="' + esc(unsub) + '">Unsubscribe</a>' : "") +
    (o.support && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(o.support) ? ' · <a href="mailto:' + esc(o.support) + '">Support</a>' : "") +
    (o.address ? '<br>' + esc(o.address) : "") + '</td></tr></table></td></tr></table></body></html>';
  const text = [fill(d.headline), fill(d.intro), ...d.sections.map((s) => [fill(s.heading), fill(s.text), s.url && s.label ? fill(s.label) + ": " + absolute(s.url) : ""].filter(Boolean).join("\n")),
    (o.button || "Open MyAVSpace") + ": " + primary, fill(d.footer), appearance?.footerNote || "", "You are receiving this because you opted in to news and offers.", "Email preferences: " + base + "/settings#messages", unsub ? "Unsubscribe: " + unsub : "", o.address || ""].filter(Boolean).join("\n\n");
  return { html, text };
}

// ---- Contrast (WCAG 2.x). Every colour pair the layout uses must stay readable: 4.5:1 for normal-size text. ----
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const contrastRatio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const MIN_CONTRAST = 4.5;
/** Readability problems in a design's colours (empty = fine). Same pairs the renderer uses. */
export function contrastIssues(raw: MarketingDesign): string[] {
  const d = normalizeDesign(raw);
  const out: string[] = [];
  if (contrastRatio(d.accent, "#ffffff") < MIN_CONTRAST) out.push("White button and headline text is hard to read on the accent colour. Choose a darker accent.");
  if (contrastRatio(d.header, "#ffffff") < MIN_CONTRAST) out.push("White text is hard to read on the header colour. Choose a darker header.");
  if (contrastRatio(d.text, "#ffffff") < MIN_CONTRAST) out.push("The text colour is hard to read on the white sections. Choose a darker text colour.");
  return out;
}

// ---- One place that turns a queued email into a designed message, for the worker and for previews. ----
export type DesignedJob = { type: string; subject: string; body: string; button: string; link: string; unsub_token: string | null; unsub_cat: string | null;
  settings: Record<string, string> };
export const unsubscribeUrl = (appUrl: string, token: string | null, cat: string | null) =>
  token && cat ? appUrl.replace(/\/+$/, "") + "/unsubscribe?t=" + token + "&c=" + cat : null;
/** null = not a designed marketing email (the worker uses its normal layout). Throws if the design can't be read. */
export function renderDesignedJob(j: DesignedJob, appUrl: string, appearance?: unknown): { html: string; text: string; unsub: string | null } | null {
  if (j.type !== "announcement" || !isDesignBody(j.body)) return null;
  const design = decodeDesign(j.body);
  if (!design) throw new Error("Invalid marketing email design");
  // The queue replaced the trailing {{first_name}} line with the recipient's first name.
  const first = j.body.split("\n").slice(2).join("\n");
  const unsub = unsubscribeUrl(appUrl, j.unsub_token, j.unsub_cat);
  const result = renderMarketing(design, { appUrl, subject: j.subject, button: j.button, link: j.link,
    name: j.settings.platform_name || "MyAVSpace", first, unsubscribe: unsub,
    address: j.settings.mailing_address, support: j.settings.support_email, appearance });
  return { ...result, unsub };
}
/** Sample unsubscribe address for previews, shaped exactly like the delivered one (placeholder token). */
export const previewUnsubscribe = (appUrl: string) => unsubscribeUrl(appUrl, "preview", "announcements")!;

// ---- Brand presets: colour sets that keep every pair readable (see contrastIssues). Text and sections are kept. ----
export const palettes: Record<string, { label: string; accent: string; header: string; background: string; text: string }> = {
  mavs: { label: "MyAVSpace purple", accent: "#8208c9", header: "#100b19", background: "#f3eff8", text: "#21192b" },
  midnight: { label: "Midnight stage", accent: "#3b2fd1", header: "#0b0d1a", background: "#eef0f8", text: "#1b1d2b" },
  ocean: { label: "Ocean blue", accent: "#0b5cad", header: "#0a1c2e", background: "#edf3f9", text: "#14222f" },
  forest: { label: "Forest green", accent: "#1d6b3a", header: "#0d1f14", background: "#eef5f0", text: "#16241b" },
  crimson: { label: "Crimson", accent: "#b0162c", header: "#1e0a0e", background: "#f8eef0", text: "#2a1418" },
  charcoal: { label: "Charcoal", accent: "#3a3f47", header: "#14161a", background: "#f1f2f4", text: "#1d2025" },
};
export const applyPalette = (d: MarketingDesign, p: { accent: string; header: string; background: string; text: string }): MarketingDesign =>
  ({ ...d, accent: p.accent, header: p.header, background: p.background, text: p.text });

/** Moves a section up (-1) or down (+1); out-of-range moves leave the list unchanged. */
export function moveSection(sections: Section[], index: number, dir: -1 | 1): Section[] {
  const to = index + dir;
  if (index < 0 || index >= sections.length || to < 0 || to >= sections.length) return sections;
  const next = sections.slice();
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}
/** Name for a duplicated template (fits the 80-character limit). */
export const copyName = (name: string) => ("Copy of " + name.trim()).slice(0, 80);

