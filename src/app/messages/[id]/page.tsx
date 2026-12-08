import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Markdown from "@/app/Markdown";
import { requireUser } from "@/lib/session";

export default async function Message({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const s = await requireUser();
  const { data } = await s.supabase.rpc("my_message", { p_id: Number(id) });
  const m = data as { subject: string; category: string; body: string; link_url: string | null; link_label: string | null; at: string } | null;
  if (!m) notFound();
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/messages" title="Messages">
      <div className="head"><div><h1>{m.subject}</h1><p className="sub">{m.category === "service" ? "Account notice" : "News"} from MyAVSpace · {new Date(m.at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p></div>
        <Link className="btn sm" href="/messages">All messages</Link></div>
      <section className="box sec"><Markdown text={m.body} />{m.link_url && <a className="btn pri" href={m.link_url}>{m.link_label || "Open"}</a>}</section>
      {m.category !== "service" && <p className="small mut">Don&apos;t want news like this? Turn it off in <Link href="/settings#messages">Settings</Link>.</p>}
    </Shell>
  );
}
