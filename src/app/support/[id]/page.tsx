import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { KIND, MEMBER_STATUS, when } from "@/lib/support";
import { closeTicket, replyTicket } from "../actions";

type T = { id: string; number: number; kind: string; subject: string; status: string; target_label: string | null; created_at: string; messages: { mine: boolean; body: string; at: string }[] };
export default async function Ticket({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireUser();
  const { data } = await s.supabase.rpc("my_ticket", { p_id: id });
  const t = data as T | null;
  if (!t) notFound();
  const [sl, sc] = MEMBER_STATUS[t.status];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} fx={showFreelancerHome(s)} active="/support" title="Support">
      <div className="head"><div><h1>{t.subject}</h1><p className="sub">#{t.number} · {KIND[t.kind]}{t.target_label ? ` · ${t.target_label}` : ""} · <span className={`chip ${sc}`}>{sl}</span></p></div>
        <Link className="btn sm" href="/support">My requests</Link></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="thread" data-testid="thread">{t.messages.map((m, i) => <div key={i} className={`msg ${m.mine ? "" : "admin"}`}>
        <div className="meta">{m.mine ? "You" : "MyAVSpace"} · {when(m.at)}</div><p>{m.body}</p></div>)}</div>
      {t.status !== "closed" ? <>
        <form action={replyTicket} className="box sec form" style={{ marginTop: 14 }}><input type="hidden" name="id" value={t.id} />
          <label className="f full">Add a reply<textarea name="body" rows={4} required maxLength={8000} data-testid="support-reply" /></label>
          <div className="row full"><button className="btn pri">Send reply</button></div></form>
        <form action={closeTicket}><input type="hidden" name="id" value={t.id} /><button className="btn sm">{t.status === "resolved" ? "All good, close it" : "Close this request"}</button></form>
      </> : <p className="small mut" style={{ marginTop: 14 }}>This request is closed. <Link href="/support/new">Open a new one</Link> if you need more help.</p>}
    </Shell>
  );
}
