import { notFound } from "next/navigation";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { featureOn } from "@/lib/flags";
import { money, type Line } from "@/lib/sales";
import { salesAction } from "@/app/account-executive/sales-actions";

type Quote = { id: string; name: string; title: string; items: Line[]; total: number; valid_until: string; status: string };
export default async function ClientQuotes({ searchParams }: { searchParams: Promise<Record<string,string | undefined>> }) {
  if (!featureOn("account_executives")) notFound();
  const s = await requireUser(); const sp = await searchParams;
  const { data, error } = await s.supabase.rpc("sales_client_quotes");
  const quotes = (data ?? []) as Quote[];
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer}
    active="/sales-quotes" title="Sales quotes">
    <div className="head"><div><h1>Sales quotes</h1><p className="sub">Quotes shared with your production company.</p></div></div>
    <Flash msg={sp.msg} err={sp.err} />
    {error ? <div className="empty">Quotes are currently unavailable.</div> : !quotes.length ? <div className="empty">No sales quotes shared yet.</div> :
      quotes.map(q => <section className="box sec" key={q.id}><h2>{q.title}</h2>
        <p>{q.name} · {q.status} · Valid through {q.valid_until}</p>
        <ul>{q.items.map((l,i) => <li key={i}>{l.description} · {l.quantity} × {money(l.unit_price)}</li>)}</ul>
        <p><b>Total {money(q.total)}</b></p>
        {q.status === "open" && <form action={salesAction} className="row"><input type="hidden" name="op" value="decide" />
          <input type="hidden" name="id" value={q.id} /><button className="btn pri" name="answer" value="yes">Accept quote</button>
          <button className="btn" name="answer" value="no">Decline quote</button></form>}
      </section>)}
  </Shell>;
}
