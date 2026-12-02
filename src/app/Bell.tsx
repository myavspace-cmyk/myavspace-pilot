import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

// Unread notices + open action items, shown in the top bar.
export default async function Bell() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const [{ count }, { data: acts }] = await Promise.all([
    sb.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user?.id ?? "").is("read_at", null),
    sb.rpc("action_items"),
  ]);
  const n = (count ?? 0) + ((acts ?? []) as unknown[]).length;
  return (
    <Link href="/notifications" className="bell" aria-label={`Notifications${n ? `, ${n} new` : ""}`} data-testid="bell">
      <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 8a6 6 0 1112 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 004 0" /></svg>
      {n > 0 && <span className="bell-n" data-testid="bell-count">{n > 99 ? "99+" : n}</span>}
    </Link>
  );
}
