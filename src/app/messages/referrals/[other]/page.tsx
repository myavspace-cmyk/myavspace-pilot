import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { UUID } from "@/lib/share-marketing";
import type { ReferralThread } from "@/lib/referrals";
import ReferralComposer from "../ReferralComposer";

export default async function ReferralChat({ params, searchParams }: {
  params: Promise<{ other: string }>; searchParams: Promise<{ before?: string }>;
}) {
  const { other } = await params;
  if (!UUID.test(other)) notFound();
  const raw = (await searchParams).before;
  if (raw !== undefined && (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1)) notFound();
  const before = raw === undefined ? null : Number(raw);
  const s = await requireUser();
  const { data, error } = await s.supabase.rpc("my_referral_thread", { p_other: other, p_before: before });
  if (!error && !data) notFound();
  const thread = data as ReferralThread | null;
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer}
    fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/messages" title="Referral chat">
    <div className="head"><div><h1>{thread?.name ?? "Referral chat"}</h1><p className="sub">Private conversation</p></div>
      <Link className="btn sm" href="/messages">All messages</Link></div>
    {error ? <div className="flash err" role="alert">This conversation couldn&apos;t load. Refresh to try again.</div> : thread &&
      <section className="box sec">
        {before !== null && <p><Link href={`/messages/referrals/${other}`}>Latest messages</Link></p>}
        {thread.messages.length === 0 && <p className="mut">No messages yet.</p>}
        <div aria-label="Conversation">
          {thread.messages.map(m => <article key={m.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
            <div className="small mut">{m.sender_id === s.user.id ? "You" : thread.name} · {new Date(m.created_at).toLocaleString("en-US")}</div>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "4px 0" }}>{m.body}</p>
          </article>)}
        </div>
        {thread.messages.length === 200 && <p><Link href={`/messages/referrals/${other}?before=${thread.messages[0].id}`}>Older messages</Link></p>}
        {before === null && <ReferralComposer other={other} live lastId={thread.messages.at(-1)?.id ?? null} />}
      </section>}
  </Shell>;
}
