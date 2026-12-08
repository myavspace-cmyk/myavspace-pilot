import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Markdown from "../../Markdown";

// Public pages written in Content Management (kind "page"), at /p/<slug>.
export const dynamic = "force-dynamic";
export default async function PublicPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sb = await createClient();
  const { data } = await sb.rpc("content_live", { p_kinds: ["page"] });
  const item = ((data ?? []) as { slug: string | null; title: string; body: string | null; link_url: string | null; link_label: string | null }[]).find((i) => i.slug === slug);
  if (!item) notFound();
  return (
    <div className="legal-page"><div className="box">
      <div className="logo"><i></i>MyAVSpace</div>
      <h1>{item.title}</h1><Markdown text={item.body} />
      {item.link_url && <p><a className="btn pri" href={item.link_url}>{item.link_label || "Learn more"}</a></p>}
    </div></div>
  );
}
