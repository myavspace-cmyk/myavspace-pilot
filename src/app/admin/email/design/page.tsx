import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { SITE_URL } from "@/lib/env";
import type { EmailType } from "@/lib/email";
import DesignEditor from "./DesignEditor";

export default async function EmailDesignPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const [{ data, error }, overview] = await Promise.all([
    s.supabase.rpc("admin_email_design_get"), s.supabase.rpc("admin_email_overview"),
  ]);
  const state = (data ?? {}) as { designs?: Record<string, unknown>; versions?: Record<string, number> };
  const types = (((overview.data ?? {}) as { types?: EmailType[] }).types ?? []).filter(t => t.managed_by === "app");
  return <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/admin/email" title="Email design">
    <div className="head"><div><h1>Email design</h1><p className="sub">Customize the full appearance of MyAVSpace emails.</p></div>
      <Link className="btn sm" href="/admin/email">Back to Email</Link></div>
    <Flash msg={sp.msg} err={sp.err} />
    {error ? <div className="empty">Only Super Admins can manage email designs, or the design migration is not installed yet.</div> :
      <DesignEditor key={JSON.stringify(state.versions ?? {}) + (sp.scope ?? "")} designs={state.designs ?? {}} versions={state.versions ?? {}} types={types} appUrl={SITE_URL || "https://myavspace.app"} initialScope={sp.scope} />}
  </Shell>;
}
