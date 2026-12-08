import Shell from "@/app/Shell";
import { requireUser } from "@/lib/session";

// Where the server sends someone who opens a feature that's switched off for them.
export default async function FeatureOff({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data } = await s.supabase.rpc("feature_info", { p_key: sp.f ?? "" });
  const f = (data ?? {}) as { name?: string; message?: string | null };
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="" title="Not available">
      <div className="head"><div><h1>{f.name ?? "This feature"} isn&apos;t available right now</h1></div></div>
      <div className="empty">{f.message ?? "It's turned off or not part of your account yet. Check back soon."} <a href="/">Back to Home</a></div>
    </Shell>
  );
}
