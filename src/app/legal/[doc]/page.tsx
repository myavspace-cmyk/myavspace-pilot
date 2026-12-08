import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Markdown from "../../Markdown";

// Public legal pages. Only versions approved by a second administrator are ever shown.
const DOCS: Record<string, [string, string]> = { terms: ["legal_terms", "Terms of Service"], privacy: ["legal_privacy", "Privacy Policy"], guidelines: ["legal_guidelines", "Community Guidelines"] };
export const dynamic = "force-dynamic";

export default async function Legal({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  const d = DOCS[doc];
  if (!d) notFound();
  const sb = await createClient();
  const { data } = await sb.rpc("content_live", { p_kinds: [d[0]] });
  const item = ((data ?? []) as { title: string; body: string | null; updated: string | null }[])[0];
  return (
    <div className="legal-page"><div className="box">
      <div className="logo"><i></i>MyAVSpace</div>
      <h1>{item?.title ?? d[1]}</h1>
      {item ? <><p className="small mut">Last updated {item.updated ? new Date(item.updated).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : ""}</p><Markdown text={item.body} /></>
        : <p>This page hasn&apos;t been published yet.</p>}
      <p className="small mut" style={{ marginTop: 24 }}><a href="/legal/terms">Terms</a> · <a href="/legal/privacy">Privacy</a> · <a href="/legal/guidelines">Community Guidelines</a> · <a href="/">MyAVSpace</a></p>
    </div></div>
  );
}
