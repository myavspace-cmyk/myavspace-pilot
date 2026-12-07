import LucideIcon from "@/app/LucideIcon";
import { SUPABASE_URL } from "@/lib/env";

export type Media = { id: string; kind: "image" | "pdf" | "video" | "video_link" | "link"; title: string | null; path: string | null; url: string | null; section_id: string | null };
export const quizMediaUrl = (path: string) => `${SUPABASE_URL}/storage/v1/object/public/quiz-media/${path.split("/").map(encodeURIComponent).join("/")}`;

// YouTube / Vimeo page links -> their embeddable players; anything else stays a plain link.
function embedUrl(u: string): string | null {
  try {
    const url = new URL(u);
    if (/(^|\.)youtube\.com$/.test(url.hostname) && url.searchParams.get("v")) return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(url.searchParams.get("v")!)}`;
    if (url.hostname === "youtu.be" && url.pathname.length > 1) return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(url.pathname.slice(1))}`;
    if (/(^|\.)youtube\.com$/.test(url.hostname) && url.pathname.startsWith("/shorts/")) return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(url.pathname.split("/")[2] ?? "")}`;
    const vm = /^\/(\d+)/.exec(url.pathname);
    if (/(^|\.)vimeo\.com$/.test(url.hostname) && vm) return `https://player.vimeo.com/video/${vm[1]}`;
  } catch { /* not a URL */ }
  return null;
}

export default function StudyMedia({ m }: { m: Media }) {
  const title = m.title ?? "";
  if (m.kind === "image" && m.path) return <figure className="sm-fig"><img src={quizMediaUrl(m.path)} alt={title} loading="lazy" />{title && <figcaption className="small mut">{title}</figcaption>}</figure>;
  if (m.kind === "video" && m.path) return <figure className="sm-fig"><video src={quizMediaUrl(m.path)} controls preload="metadata" />{title && <figcaption className="small mut">{title}</figcaption>}</figure>;
  if (m.kind === "video_link" && m.url) {
    const e = embedUrl(m.url);
    return e ? <figure className="sm-fig"><div className="sm-embed"><iframe src={e} title={title || "Video"} loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen /></div>{title && <figcaption className="small mut">{title}</figcaption>}</figure>
      : <a className="sm-link" href={m.url} target="_blank" rel="noopener noreferrer"><LucideIcon name="play" size={16} />{title || "Watch the video"}<LucideIcon name="external-link" size={13} /></a>;
  }
  if (m.kind === "pdf" && m.path) return <a className="sm-link" href={quizMediaUrl(m.path)} target="_blank" rel="noopener noreferrer"><LucideIcon name="book-open" size={16} />{title || "Open the PDF"} (PDF)<LucideIcon name="external-link" size={13} /></a>;
  if (m.kind === "link" && m.url) return <a className="sm-link" href={m.url} target="_blank" rel="noopener noreferrer"><LucideIcon name="external-link" size={16} />{title || m.url}</a>;
  return null;
}
