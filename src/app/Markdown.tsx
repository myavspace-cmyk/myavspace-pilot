import type { ReactNode } from "react";

// A small, safe Markdown subset for admin-written content: headings (#, ##, ###), bullet and numbered lists,
// paragraphs, **bold**, *italic* and [links](https://… or /…). Everything else is shown as plain text (no HTML).
function inline(t: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(((?:https:\/\/|\/)[^\s)]+)\)/g;
  let last = 0; let m: RegExpExecArray | null; let i = 0;
  while ((m = re.exec(t))) {
    if (m.index > last) out.push(t.slice(last, m.index));
    if (m[1]) out.push(<b key={`${key}b${i++}`}>{m[1]}</b>);
    else if (m[2]) out.push(<em key={`${key}i${i++}`}>{m[2]}</em>);
    else out.push(<a key={`${key}a${i++}`} href={m[4]} rel={m[4].startsWith("/") ? undefined : "noopener"} target={m[4].startsWith("/") ? undefined : "_blank"}>{m[3]}</a>);
    last = m.index + m[0].length;
  }
  if (last < t.length) out.push(t.slice(last));
  return out;
}

export default function Markdown({ text }: { text: string | null | undefined }) {
  const blocks = (text ?? "").replace(/\r/g, "").split(/\n{2,}/);
  return <div className="md">{blocks.map((b, bi) => {
    const lines = b.split("\n").filter((l) => l.trim() !== "");
    if (!lines.length) return null;
    const h = /^(#{1,3})\s+(.*)$/.exec(lines[0]);
    if (h && lines.length === 1) { const lvl = h[1].length + 1; const T = (`h${lvl}` as "h2" | "h3" | "h4"); return <T key={bi}>{inline(h[2], `h${bi}`)}</T>; }
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) return <ul key={bi}>{lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*[-*]\s+/, ""), `${bi}-${li}`)}</li>)}</ul>;
    if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) return <ol key={bi}>{lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*\d+[.)]\s+/, ""), `${bi}-${li}`)}</li>)}</ol>;
    return <p key={bi}>{lines.flatMap((l, li) => li ? [<br key={`br${li}`} />, ...inline(l, `${bi}-${li}`)] : inline(l, `${bi}-${li}`))}</p>;
  })}</div>;
}
