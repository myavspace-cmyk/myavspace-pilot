import { redirect } from "next/navigation";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { featureOn } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { COLORS, GROUPS_FLAG } from "@/lib/groups";
import { createGroup } from "../actions";
import "../groups.css";

export default async function NewGroup({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn(GROUPS_FLAG)) redirect("/messages");
  const sp = await searchParams; const s = await requireUser();
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/messages" title="Messages">
      <div className="head"><div><h1>New group</h1><p className="sub">You&apos;ll get a link to share. You can add a photo and choose who can text on the next page.</p></div><Link className="btn sm" href="/messages">Messages</Link></div>
      <Flash err={sp.err} />
      <form action={createGroup} className="box sec form" data-testid="group-new">
        <label className="f full">Group title<input name="title" required minLength={2} maxLength={60} /></label>
        <label className="f full">Group details (optional)<textarea name="details" rows={3} maxLength={1000} placeholder="What the group is for, and any rules" /></label>
        <fieldset className="grp-colors full"><legend className="small">Group color</legend>{COLORS.map(([c, l], i) => <label key={c} className="small"><input type="radio" name="color" value={c} defaultChecked={i === 0} /><i style={{ background: c }} />{l}</label>)}</fieldset>
        <div className="row full"><button className="btn pri">Create group</button></div>
      </form>
    </Shell>
  );
}
