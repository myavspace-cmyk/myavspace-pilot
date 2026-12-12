import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { KIND, KIND_HINT, TARGET } from "@/lib/support";
import { createTicket } from "../actions";

export default async function NewTicket({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const kind = sp.kind && KIND[sp.kind] ? sp.kind : "help";
  const type = sp.type && TARGET[sp.type] && sp.id && /^[0-9a-f-]{36}$/i.test(sp.id) ? sp.type : "";
  const back = `/support/new?${new URLSearchParams(Object.entries({ kind, type, id: type ? sp.id ?? "" : "" }).filter(([, x]) => x) as [string, string][])}`;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} fx={showFreelancerHome(s)} active="/support" title="Support">
      <div className="head"><div><h1>{kind === "report" && type ? `Report this ${TARGET[type]}` : kind === "appeal" && type ? `Appeal: your ${TARGET[type]}` : "New request"}</h1>
        <p className="sub">{type ? `We'll attach the ${TARGET[type]} you came from, so moderators can see exactly what you mean.` : "Tell us what's going on."}</p></div>
        <Link className="btn sm" href="/support">My requests</Link></div>
      <Flash err={sp.err} />
      <form action={createTicket} className="box sec form" data-testid="support-form">
        <input type="hidden" name="back" value={back} /><input type="hidden" name="type" value={type} /><input type="hidden" name="id" value={type ? sp.id : ""} />
        <fieldset className="full" style={{ border: 0, padding: 0, margin: 0 }}><legend className="small" style={{ marginBottom: 6 }}>What is this?</legend>
          <div className="grid g2">{Object.entries(KIND).map(([k, l]) => <label key={k} className="hrow" style={{ cursor: "pointer" }}>
            <span className="row" style={{ alignItems: "flex-start" }}><input type="radio" name="kind" value={k} defaultChecked={k === kind} style={{ width: "auto", marginTop: 4 }} />
              <span><b>{l}</b><div className="small mut">{KIND_HINT[k]}</div></span></span></label>)}</div></fieldset>
        <label className="f full">Subject<input name="subject" required minLength={3} maxLength={160} data-testid="support-subject" /></label>
        <label className="f full">Details<textarea name="body" rows={7} required minLength={10} maxLength={8000} data-testid="support-body"
          placeholder={kind === "report" ? "What's wrong with it? Dates, names and what happened help us act quickly." : "Tell us what happened and what you'd like us to do."} /></label>
        <p className="small mut full">Don&apos;t include passwords or card numbers. For emergencies on a job site, call 911.</p>
        <div className="row full"><button className="btn pri" data-testid="support-send">Send to MyAVSpace</button></div>
      </form>
    </Shell>
  );
}
