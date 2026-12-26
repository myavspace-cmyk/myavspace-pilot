import { loadPersonPhotos } from "@/lib/person-photos";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import ReportLink from "@/app/ReportLink";
import AdSlot from "@/app/AdSlot";
import Link from "next/link";
import Shell, { Avatar } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { pinPost, removePost, savePost } from "./actions";

type Post = { id: string; org_id: string; author: string; kind: string; audience: string; title: string; body: string | null; event_id: string | null; pinned: boolean; created_at: string;
  orgs: { name: string } | null; events: { name: string } | null };
const KIND: Record<string, [string, string]> = { last_minute: ["Last-minute", "red"], company: ["Company update", "blue"], industry: ["Industry", "green"] };
const AUD: Record<string, string> = { company: "Company only", crew: "Company and crew", everyone: "Everyone on MyAVSpace" };
const TABS: [string, string][] = [["all", "All"], ["last_minute", "Last-minute"], ["company", "Company update"], ["industry", "Industry"]];

export default async function Bulletin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const m = s.memberships[0];
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "all";
  let q = s.supabase.from("posts").select("id, org_id, author, kind, audience, title, body, event_id, pinned, created_at, orgs(name), events(name)")
    .order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(100);
  if (tab !== "all") q = q.eq("kind", tab);
  const [{ data, error: postsErr }, { data: evs }] = await Promise.all([q, m ? s.supabase.from("events").select("id, name").order("start_date") : Promise.resolve({ data: [] as { id: string; name: string }[] })]);
  const posts = (data ?? []) as unknown as Post[];
  const ids = [...new Set(posts.map((p) => p.author))];
  const { data: profs } = ids.length ? await s.supabase.rpc("people_names", { p_ids: ids }) : { data: [] };
  const names = new Map(((profs ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const photos = await loadPersonPhotos(s.supabase, ids, "bulletin");
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/bulletin" title="Bulletin">
      <div className="head"><div><h1>Bulletin</h1><p className="sub">Industry news, last-minute crew notices and company updates. You see posts meant for you.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <AdSlot placement="bulletin" />
      <div className="tabs">{TABS.map(([k, l]) => <Link key={k} href={k === "all" ? "/bulletin" : `/bulletin?tab=${k}`} className={tab === k ? "on" : ""} data-testid={`btab-${k}`}>{l}</Link>)}</div>
      {m && (
        <details className="box sec"><summary style={{ cursor: "pointer" }} data-testid="new-post"><b>New post</b></summary>
          <form action={savePost} className="form" style={{ marginTop: 10 }}>
            <input type="hidden" name="org" value={m.org_id} />
            <label className="f">Type<select name="kind" data-testid="post-kind"><option value="company">Company update</option><option value="last_minute">Last-minute (notifies people)</option><option value="industry">Industry</option></select></label>
            <label className="f">Who sees it<select name="audience" data-testid="post-audience"><option value="company">Company only</option><option value="crew">Company and crew</option><option value="everyone">Everyone on MyAVSpace</option></select></label>
            <label className="f full">Title<input name="title" required maxLength={140} data-testid="post-title" /></label>
            <label className="f full">Details<textarea name="body" rows={3} maxLength={2000} data-testid="post-body" /></label>
            <label className="f">Show (optional)<select name="event"><option value="">None</option>{(evs ?? []).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <div className="full"><button className="btn pri" data-testid="post-send">Post</button></div>
          </form>
        </details>
      )}
      {postsErr ? <div className="flash err" data-testid="load-error">Posts couldn&apos;t load. Refresh to try again.</div> : posts.length === 0 && <div className="empty">No posts yet.</div>}
      <div className="grid">{posts.map((p) => {
        const [kl, kc] = KIND[p.kind] ?? ["Post", ""];
        const canManage = m && m.org_id === p.org_id && m.role === "admin";
        return (
          <article key={p.id} className="box post" data-testid="post" data-kind={p.kind}>
            <div className="row"><span className={`chip ${kc}`}>{kl}</span>{p.pinned && <span className="chip" data-testid="pinned">Pinned</span>}
              <span className="small mut" style={{ marginLeft: "auto" }}>{new Date(p.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span><ReportLink type="post" id={p.id} /></div>
            <h3 style={{ margin: "8px 0 4px" }}>{p.title}</h3>
            {p.body && <p className="small" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.body}</p>}
            <div className="row small mut" style={{ marginTop: 8 }}><Avatar name={names.get(p.author) ?? "?"} photo={photos.get(p.author)} />{names.get(p.author) ?? "Someone"} · {p.orgs?.name}{p.events ? ` · ${p.events.name}` : ""}{m?.org_id === p.org_id ? ` · ${AUD[p.audience]}` : ""}</div>
            {(canManage || p.author === s.user.id) && (
              <div className="row" style={{ marginTop: 8 }}>
                {canManage && <form action={pinPost}><input type="hidden" name="post" value={p.id} /><input type="hidden" name="pin" value={p.pinned ? "0" : "1"} /><button className="btn sm" data-testid="pin-post">{p.pinned ? "Unpin" : "Pin"}</button></form>}
                <form action={removePost}><input type="hidden" name="post" value={p.id} /><button className="btn sm" data-testid="remove-post">Remove</button></form>
              </div>
            )}
          </article>
        );
      })}</div>
    </Shell>
  );
}
