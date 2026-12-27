import { loadPersonPhotos } from "@/lib/person-photos";
import { companyStaff } from "@/lib/company-scope";
import { loadPeoplePro, underName } from "@/lib/positions";
import EvalBadge from "@/app/EvalBadge";
import Link from "next/link";
import Shell, { Avatar } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { addToRoster } from "./actions";
import { denyInhouseTech } from "@/lib/office-guard";

type Hit = { user_id: string; full_name: string; role_title: string | null; city: string | null; skills: string[]; bio: string | null; on_my_roster: boolean };

export default async function Find({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  await denyInhouseTech(s);
  const m = s.memberships[0];
  const allowed = m && (m.orgs.kind === "labor" || m.orgs.kind === "production");
  const canAdd = m?.orgs.kind === "labor" && m.role === "admin";
  const q = (sp.q ?? "").trim();
  const { data, error } = allowed ? await s.supabase.rpc("find_freelancers", { p_q: q }) : { data: [], error: null };
  const hits = (data ?? []) as Hit[];
  const pro = await loadPeoplePro(s.supabase, hits.map((h) => h.user_id));
  const photos = await loadPersonPhotos(s.supabase, hits.map((h) => h.user_id), "directory");
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} active="/find" title="Find freelancers">
      <div className="head"><div><h1>Find freelancers</h1><p className="sub">Freelancers who chose to be findable. Contact details stay private until they&apos;re booked.</p></div></div>
      <Flash msg={sp.msg} err={sp.err ?? (error ? error.message : undefined)} />
      {!allowed ? <div className="empty">Freelancer search is for production and labor companies.</div> : <>
        <form className="row sec" action="/find">
          <input name="q" defaultValue={q} placeholder="Search by name, role, city or skill" style={{ flex: 1 }} data-testid="find-q" />
          <button className="btn pri" data-testid="find-go">Search</button>
        </form>
        {hits.length === 0 && <div className="empty">No findable freelancers match{q ? ` "${q}"` : ""}.</div>}
        <div className="grid g2">{hits.map((h) => (
          <div key={h.user_id} className="box" data-testid="find-hit" data-name={h.full_name}>
            <div className="row"><Avatar name={h.full_name} photo={photos.get(h.user_id)} /><div><b>{h.full_name}</b> <EvalBadge pro={pro.get(h.user_id)} /><div className="small mut" data-testid="under-name">{[underName(pro.get(h.user_id), h.role_title), h.city].filter(Boolean).join(" · ")}</div></div>
              {h.on_my_roster && <span className="chip green" style={{ marginLeft: "auto" }} data-testid="on-roster">On your crew list</span>}</div>
            {h.skills?.length ? <p className="small" style={{ margin: "8px 0 0" }}>{h.skills.join(", ")}</p> : null}
            {h.bio && <p className="small mut" style={{ margin: "6px 0 0" }}>{h.bio}</p>}
            {canAdd && !h.on_my_roster && (
              <form action={addToRoster} style={{ marginTop: 10 }}>
                <input type="hidden" name="org" value={m.org_id} /><input type="hidden" name="user" value={h.user_id} /><input type="hidden" name="q" value={q} />
                <button className="btn sm pri" data-testid="add-to-roster">Add to crew list</button>
              </form>
            )}
          </div>
        ))}</div>
        {m.orgs.kind === "production" && <p className="small mut" style={{ marginTop: 12 }}>To book someone, ask your labor company to add them, or <Link href="/">route a position</Link> to a labor company.</p>}
      </>}
    </Shell>
  );
}
