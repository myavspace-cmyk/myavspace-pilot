// The app shell's per-user reads (menus, badges, banners), started once per request and shared (React cache is per
// request). requireUser() starts them as soon as the user is known, so they run alongside the page's own queries; the
// shell then awaits the same promise. Every read is the same query, with the same database permission checks, as
// before: this only changes when they start and that they run together instead of one after another.
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { featureOn } from "@/lib/flags";
import { isEmailVerified } from "@/lib/email-verification";

export const userShellData = cache(async (sb: SupabaseClient, userId: string) => {
  const none = Promise.resolve({ data: null });
  const [me, pref, adminRows, offData, notices, aeAccess, verified, testAs, unread, deptRows, menuPrefs] = await Promise.all([
    sb.from("profiles").select("role_title, avatar_path, avatar_pos").eq("id", userId).maybeSingle(),
    sb.from("user_positions").select("av_positions(acronym, title)").eq("user_id", userId).eq("is_preferred", true).is("removed_at", null).maybeSingle(),
    sb.rpc("my_admin"),
    sb.rpc("my_features_off"),
    sb.rpc("content_live", { p_kinds: ["banner", "announcement"] }),
    // Account Executive access ships disabled (MAVS_FEATURES: account_executives) until its migration is applied.
    featureOn("account_executives") ? sb.rpc("ae_access") : Promise.resolve({ data: false }),
    isEmailVerified(sb),
    // Test accounts (switch: test_accounts): a clear banner while an admin is inside a sample account.
    featureOn("test_accounts") ? sb.rpc("my_test_account") : none,
    // Unread notifications for the menu badge: this person's own rows only (same query as the header bell).
    sb.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null),
    featureOn("workstations") ? sb.from("memberships").select("org_id, department").eq("user_id", userId) : none,
    featureOn("workstations") && featureOn("menu_organizer") ? sb.rpc("my_menu_prefs") : none,
  ]);
  return {
    me: me.data,
    pref: pref.data, adminRows: adminRows.data, offData: offData.data, notices: notices.data, aeAccess: aeAccess.data,
    unverified: !verified, testAs: testAs.data, unreadCount: unread.count ?? 0, deptRows: deptRows.data, menuPrefs: menuPrefs.data,
  };
});
