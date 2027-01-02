// Shared, bounded email appearance settings. Text, URLs and colors are validated again at render time.
export type BlockType = "message" | "action" | "heading" | "text" | "image" | "divider" | "card" | "button";
export type EmailBlock = { id: string; type: BlockType; title: string; text: string; url: string; label: string; alt: string };
export const BLOCK_TYPES: BlockType[] = ["message","action","heading","text","image","divider","card","button"];
export const newEmailBlock = (type: BlockType, id: string): EmailBlock => ({ id, type, title: "", text: "", url: "", label: "", alt: "" });
export const DEFAULT_BLOCKS = [newEmailBlock("message", "message"), newEmailBlock("action", "action")];
export function normalizeBlocks(value: unknown): EmailBlock[] {
  if (!Array.isArray(value) || value.length > 12) return DEFAULT_BLOCKS.map(b => ({ ...b }));
  const blocks = value.map((raw: unknown) => {
    const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const type = BLOCK_TYPES.includes(b.type as BlockType) ? b.type as BlockType : null;
    if (!type || typeof b.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(b.id)) return null;
    const str = (k: string, n: number) => typeof b[k] === "string" ? (b[k] as string).slice(0,n) : "";
    const url = str("url", 1500);
    const safe = type === "image" ? emailImageUrl(url) : type === "button" && /^\/(?![\/\\])[^\s\\]*$/.test(url) ? url : "";
    return { id: b.id, type, title: str("title",160), text: str("text",1200), url: safe, label: str("label",40), alt: str("alt",200) };
  });
  if (blocks.some(b => !b) || new Set(blocks.map(b => b?.id)).size !== blocks.length ||
      blocks.filter(b => b?.type === "message").length !== 1 || blocks.filter(b => b?.type === "action").length !== 1)
    return DEFAULT_BLOCKS.map(b => ({ ...b }));
  return blocks as EmailBlock[];
}
export type EmailDesign = {
  background: string; surface: string; header: string; headerText: string; text: string;
  muted: string; button: string; footer: string; font: "sans" | "serif"; align: "left" | "center";
  width: number; radius: number; logoSize: number; showName: boolean;
  logoUrl: string; bannerUrl: string; bannerAlt: string; footerNote: string; preheader: string; blocks: EmailBlock[];
};
export const DEFAULT_EMAIL_DESIGN: EmailDesign = {
  background: "#f4f2f7", surface: "#ffffff", header: "#0d0b14", headerText: "#ece9f5",
  text: "#1d1a24", muted: "#6b6575", button: "#7a12c9", footer: "#ffffff",
  font: "sans", align: "left", width: 560, radius: 6, logoSize: 28, showName: true,
  logoUrl: "", bannerUrl: "", bannerAlt: "", footerNote: "", preheader: "", blocks: DEFAULT_BLOCKS,
};
export const EDITORIAL_EMAIL_DESIGN: EmailDesign = {
  ...DEFAULT_EMAIL_DESIGN, background: "#f1f1f1", header: "#ffffff", headerText: "#17131c",
  button: "#8208c9", font: "serif", radius: 0,
};
const color = (v: unknown, fallback: string) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
const bounded = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback;
const str = (v: unknown, max: number) => typeof v === "string" ? v.slice(0, max) : "";
export function emailImageUrl(v: unknown): string {
  if (typeof v !== "string" || v.length > 1500 || /[\u0000-\u0020\\]/.test(v)) return "";
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch { return ""; }
}
export function normalizeEmailDesign(value: unknown): EmailDesign {
  const d = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const f = DEFAULT_EMAIL_DESIGN;
  return {
    background: color(d.background, f.background), surface: color(d.surface, f.surface),
    header: color(d.header, f.header), headerText: color(d.headerText, f.headerText),
    text: color(d.text, f.text), muted: color(d.muted, f.muted), button: color(d.button, f.button),
    footer: color(d.footer, f.footer), font: d.font === "serif" ? "serif" : "sans",
    align: d.align === "center" ? "center" : "left", width: bounded(d.width, f.width, 480, 720),
    radius: bounded(d.radius, f.radius, 0, 24), logoSize: bounded(d.logoSize, f.logoSize, 16, 80),
    showName: typeof d.showName === "boolean" ? d.showName : f.showName,
    logoUrl: emailImageUrl(d.logoUrl), bannerUrl: emailImageUrl(d.bannerUrl),
    bannerAlt: str(d.bannerAlt, 200), footerNote: str(d.footerNote, 1000), preheader: str(d.preheader, 150), blocks: d.blocks === undefined ? DEFAULT_BLOCKS.map(b => ({ ...b })) : normalizeBlocks(d.blocks),
  };
}
const lum = (h: string) => {
  const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export function emailDesignIssues(d: EmailDesign): string[] {
  const pairs: [string, string, string][] = [
    ["Header text", d.headerText, d.header], ["Body text", d.text, d.surface],
    ["Body note", d.muted, d.surface], ["Footer text", d.muted, d.footer], ["Button text", "#ffffff", d.button],
  ];
  return pairs.filter(([, a, b]) => {
    const x = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x[0] + 0.05) / (x[1] + 0.05) < 4.5;
  }).map(([label]) => label + " needs more contrast.");
}
export type EmailDesignSet = Record<string, EmailDesign>;
export function resolveEmailDesign(set: unknown, key: string): EmailDesign {
  const s = (set && typeof set === "object" ? set : {}) as Record<string, unknown>;
  return normalizeEmailDesign(s[key] ?? s.global);
}
export const emailFont = (d: EmailDesign) => d.font === "serif" ? "Georgia,Times New Roman,serif" : "Arial,Helvetica,sans-serif";
export const designEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
export function emailFrame(d: EmailDesign, o: { appUrl: string; name: string; preheader: string; content: string; footer: string }): string {
  const e = designEscape;
  const logo = d.logoUrl || o.appUrl + (lum(d.header) > 0.45 ? "/brand-logo/watermark.png" : "/brand-logo/header.png");
  const font = emailFont(d);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${e(o.preheader)}</title></head>
<body style="margin:0;padding:0;background:${d.background};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${e(o.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${d.background}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:${d.width}px">
<tr><td align="${d.align}" style="background:${d.header};color:${d.headerText};border-radius:${d.radius}px ${d.radius}px 0 0;padding:18px 24px;font:700 17px/1.3 ${font}">
<img src="${e(logo)}" alt="${e(o.name)}" height="${d.logoSize}" style="height:${d.logoSize}px;width:auto;max-width:160px;border:0;vertical-align:middle">${d.showName ? ` <span style="vertical-align:middle;color:${d.headerText}">${e(o.name)}</span>` : ""}</td></tr>
${d.bannerUrl ? `<tr><td><img src="${e(d.bannerUrl)}" alt="${e(d.bannerAlt)}" style="display:block;width:100%;height:auto;border:0"></td></tr>` : ""}
<tr><td align="${d.align}" style="background:${d.surface};color:${d.text};padding:28px 24px 8px;font:15px/1.55 ${font}">${o.content}</td></tr>
<tr><td align="${d.align}" style="background:${d.footer};border-radius:0 0 ${d.radius}px ${d.radius}px;border-top:1px solid #ece9f2;padding:16px 24px;color:${d.muted};font:12px/1.5 ${font}">${d.footerNote ? e(d.footerNote) + "<br>" : ""}${o.footer}</td></tr>
</table></td></tr></table></body></html>`;
}
export function emailButton(d: EmailDesign, label: string, url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="background:${d.button};border-radius:${d.radius}px"><a href="${designEscape(url)}" style="display:inline-block;padding:12px 22px;font:600 15px/1.3 ${emailFont(d)};color:#ffffff;text-decoration:none">${designEscape(label)}</a></td></tr></table>`;
}

