import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import Shell from "@/app/Shell";
import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { featureOn } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { groupPhotoUrls } from "@/lib/group-photos";
import { GROUPS_FLAG, chatRows, isId, type Group, type Msg } from "@/lib/groups";
import ChatRoom from "./ChatRoom";
import "../groups.css";
import "../chat.css";

export default async function GroupChat({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn(GROUPS_FLAG)) redirect("/messages");
  const { id } = await params; if (!isId(id)) notFound();
  const sp = await searchParams; const s = await requireUser();
  const before = /^\d{1,15}$/.test(sp.before ?? "") ? Number(sp.before) : null;
  const [a, b] = await Promise.all([s.supabase.rpc("my_group", { p_id: id }), s.supabase.rpc("my_group_messages", { p_id: id, p_before: before })]);
  const g = a.data as Group | null; const list = (b.data ?? []) as Msg[];
  if (!a.error && !g) notFound();
  const urls = await groupPhotoUrls(s.supabase, [g?.photo ?? null, g?.backdrop_photo ?? null, ...list.map((m) => m.photo)]);
  const active = g?.people.filter((p) => p.status === "active").length ?? 0; const waiting = g?.people.filter((p) => p.status === "pending").length ?? 0;
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/messages" title="Messages">
      {a.error || !g ? <><div className="flash err" data-testid="load-error">This group couldn&apos;t load. Refresh to try again.</div><Link className="btn sm" href="/messages">Messages</Link></>
        : <ChatRoom g={g} list={chatRows(list, urls)} photoUrl={urls.get(g.photo ?? "")} backdropUrl={g.backdrop === "photo" ? urls.get(g.backdrop_photo ?? "") : undefined} failed={!!b.error}
          members={`${active} ${active === 1 ? "member" : "members"}${waiting > 0 ? ` · ${waiting} waiting to join` : ""}`} flash={{ msg: sp.msg, err: sp.err }}
          older={list.length === 50 ? `/messages/groups/${id}?before=${list[0].id}` : undefined} newest={before ? `/messages/groups/${id}` : undefined} />}
    </Shell>
  );
}
