import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/auth/", "/signup", "/mavs-admin/login", "/mavs-admin/accept", "/legal", "/p/", "/maintenance", "/unsubscribe", "/api/unsubscribe", "/forgot-password", "/pro/"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list: { name: string; value: string; options?: CookieOptions }[]) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  const { data: { user } } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  if (!user && path !== "/" && !PUBLIC.some((p) => path.startsWith(p))) {  // "/" is the public landing page for visitors
    const url = request.nextUrl.clone();
    const adminArea = path === "/admin" || path.startsWith("/admin/") || path.startsWith("/mavs-admin/");
    url.pathname = adminArea ? "/mavs-admin/login" : "/login";
    url.search = adminArea && path.startsWith("/admin") ? `?next=${encodeURIComponent(path + request.nextUrl.search)}` : "";
    return NextResponse.redirect(url);
  }
  // Accounts that are blocked, suspended, pending approval or rejected can't use the app (sign-in is also refused
  // by the auth server; this turns away a session that was already open).
  if (user && !path.startsWith("/account-status") && !path.startsWith("/auth/")) {
    const { data } = await supabase.rpc("my_account_state");
    const st = (data as { approval: string; blocked: boolean; suspended_until: string | null }[] | null)?.[0];
    if (st && (st.blocked || st.approval !== "approved" || st.suspended_until)) {
      const url = request.nextUrl.clone();
      url.pathname = "/account-status";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }
  // Feature switches and maintenance mode (checked on the server for every member page; the database checks again on writes).
  const exempt = ["/admin", "/mavs-admin", "/auth/", "/account-status", "/maintenance", "/feature-off", "/legal", "/p/", "/api/", "/login", "/signup", "/unsubscribe"];
  if (user && !exempt.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`) || path === p.replace(/\/$/, ""))) {
    const { data: gate } = await supabase.rpc("feature_gate", { p_path: path });
    if (typeof gate === "string" && gate !== "ok") {
      const url = request.nextUrl.clone();
      url.pathname = gate === "maintenance" ? "/maintenance" : "/feature-off";
      url.search = gate.startsWith("off:") ? `?f=${encodeURIComponent(gate.slice(4))}` : "";
      return NextResponse.redirect(url);
    }
  }
  // MAVS Admin area: the database decides (admin membership, AAL2, 15-minute idle lock, 8-hour limit) and keeps the
  // admin session alive on each request. Anything but "ok" goes to the matching admin sign-in step.
  if (user && (path === "/admin" || path.startsWith("/admin/"))) {
    const { data: st } = await supabase.rpc("admin_gate");
    const state = typeof st === "string" ? st : "login";
    if (state !== "ok") {
      const next = path + request.nextUrl.search;
      const q = `next=${encodeURIComponent(next)}`;
      const to = state === "not_admin" ? "/" : state === "blocked" ? "/account-status" : state === "mfa" ? `/mavs-admin/verify?${q}`
        : state === "enroll" ? `/mavs-admin/setup?${q}` : state === "locked" ? `/mavs-admin/verify?mode=unlock&${q}`
        : `/mavs-admin/login?${q}${state === "expired" ? "&expired=1" : ""}`;
      const url = request.nextUrl.clone();
      const [p0, s0] = to.split("?");
      url.pathname = p0;
      url.search = s0 ? `?${s0}` : "";
      return NextResponse.redirect(url);
    }
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|brand/|offline/).*)"],  // /brand: public logo files (landing page); /offline: static offline shell with its own policy (next.config)
};
