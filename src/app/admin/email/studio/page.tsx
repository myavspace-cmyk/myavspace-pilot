import Link from "next/link";
import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";
import type { EmailType } from "@/lib/email";
import { SITE_URL } from "@/lib/env";
import EmailStudio, { type StudioState } from "./EmailStudio";

export default async function StudioPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const [{ data, error }, overview] = await Promise.all([
    s.supabase.rpc("admin_studio_state"), s.supabase.rpc("admin_email_overview"),
  ]);
  const types = (((overview.data ?? {}) as { types?: EmailType[] }).types ?? []).filter(t => t.managed_by === "app");
  const settings = ((overview.data ?? {}) as { settings?: Record<string,string> }).settings ?? {};
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/email" title="Email Studio">
    <div className="head"><div><h1>Email Studio</h1><p className="sub">Design, preview and publish MyAVSpace emails.</p></div>
      <Link className="btn sm" href="/admin/email">Email settings</Link></div>
    {error ? <div className="empty">Super Admin access and the Email Studio migration are required.</div> :
      <EmailStudio state={data as StudioState} types={types} appUrl={SITE_URL.startsWith("https://") ? SITE_URL : "https://myavspace.app"} settings={settings} initialScope={sp.scope} />}
  </Shell>;
}
