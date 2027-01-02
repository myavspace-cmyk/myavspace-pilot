import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { autoLogoutCookie, idleExpired, isSessionCookie, LAST_ACTIVE_COOKIE, savedMinutes, signedInAt, signInPath, skipsIdleCheck } from "@/lib/auto-logout";
import { featureOn } from "@/lib/flags";
import { GROUPS_FLAG, INVITE_COOKIE, INVITE_SEEN, isToken } from "@/lib/groups";
import { buildCsp, cspHeaderName, cspMode, parseMediaHosts, CSP_REPORT_PATH } from "@/lib/csp";

const PUBLIC = ["/api/email-assets/", "/r/", "/share-preview.png", "/brand-logo/", "/api/company-signin-logo/", "/api/platform-logo", "/.well-known/oauth-", "/api/agent/", "/agent/authorize", "/manifest.webmanifest", "/app-icons/", "/sw.js", "/login", "/auth/", "/signup", "/mavs-admin/login", "/mavs-admin/accept", "/legal", "/p/", "/invoice-link/", "/maintenance", "/unsubscribe", "/api/unsubscribe", "/forgot-password", "/pro/", "/g/", CSP_REPORT_PATH];

export async function proxy(request: NextRequest) {
  // Content security policy (off unless MAVS_CSP is set): a fresh nonce per request, passed to Next.js on the request
  // headers so it nonces its own scripts, and sent to the browser on the response.
  const csp = cspHeaderName(cspMode());
  const policy = csp ? buildCsp(btoa(crypto.randomUUID()), { supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, dev: process.env.NODE_ENV === "development", mediaHosts: parseMediaHosts() }) : null;
  const pass = () => {
    if (!csp || !policy) return NextResponse.next({ request });
    const headers = new Headers(request.headers); headers.set(csp, policy);
    return NextResponse.next({ request: { headers } });
  };
  let response = pass();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list: { name: string; value: string; options?: CookieOptions }[]) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = pass();
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  // A temporary Auth outage cannot establish whether a session ended. Do not turn it into a login redirect.
  // Access remains denied until verification succeeds.
  if (path === "/api/session-activity" && !user && authError &&
      (authError.name === "AuthRetryableFetchError" || authError.status === 0 || (authError.status ?? 0) >= 500)) {
    return NextResponse.json({ error: "Session verification temporarily unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  // Auto logout (Settings): a session inactive for longer than its saved limit ends here, before anything is read or
  // shown. Only this device's session ends. Accounts with no saved limit skip this entirely.
  const minutes = user && !skipsIdleCheck(path, request.method) ? savedMinutes(request.cookies.get(autoLogoutCookie(user.id))?.value) : null;
  if (user && minutes) {
    const { data: { session } } = await supabase.auth.getSession();
    if (idleExpired({ minutes, lastActive: request.cookies.get(LAST_ACTIVE_COOKIE)?.value, signedIn: signedInAt(session?.access_token), now: Date.now() })) {
      const stale = request.cookies.getAll().map((c) => c.name).filter(isSessionCookie);
      await supabase.auth.signOut({ scope: "local" });
      // The cookies go even if the auth server couldn't be reached.
      stale.forEach((n) => request.cookies.delete(n));
      const isPublic = path !== "/" && PUBLIC.some((p) => path.startsWith(p));
      if (isPublic) response = pass();
      else {
        const [p0, s0] = signInPath(path, request.nextUrl.search, "inactive").split("?");
        const url = request.nextUrl.clone(); url.pathname = p0; url.search = `?${s0}`;
        response = NextResponse.redirect(url);
      }
      stale.forEach((n) => response.cookies.set(n, "", { path: "/", maxAge: 0 }));
      if (csp && policy) response.headers.set(csp, policy);
      return response;
    }
  }
  if (!user && path !== "/" && path !== "/api/account-favicon" && !PUBLIC.some((p) => path.startsWith(p))) {  // "/" is the public landing page for visitors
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
  const exempt = ["/r/", "/share-preview.png", "/launch", "/admin", "/mavs-admin", "/auth/", "/account-status", "/maintenance", "/feature-off", "/legal", "/p/", "/api/", "/login", "/signup", "/unsubscribe"];
  if (user && !exempt.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`) || path === p.replace(/\/$/, ""))) {
    const { data: gate } = await supabase.rpc("feature_gate", { p_path: path });
    if (typeof gate === "string" && gate !== "ok") {
      const url = request.nextUrl.clone();
      url.pathname = gate === "maintenance" ? "/maintenance" : "/feature-off";
      url.search = gate.startsWith("off:") ? `?f=${encodeURIComponent(gate.slice(4))}` : "";
      return NextResponse.redirect(url);
    }
  }
  // Opened a group link before signing in (src/app/g): go to the invite once, now that they're in.
  if (user && path === "/" && featureOn(GROUPS_FLAG) && isToken(request.cookies.get(INVITE_COOKIE)?.value) && !request.cookies.has(INVITE_SEEN)) {
    const url = request.nextUrl.clone(); url.pathname = "/messages/join"; url.search = "";
    const to = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => to.cookies.set(c));
    to.cookies.set(INVITE_SEEN, "1", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 86400 });
    return to;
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
  if (csp && policy) response.headers.set(csp, policy);
  return response;
}

export const config = {
  // Skipped: static files, and public images/icons that are the same for everyone and already skip the sign-in redirect
  // (/brand, /brand-logo, /app-icons, /api/platform-logo, /api/company-signin-logo, /sw.js). They used to cost a
  // sign-in check and an account-state check each. Every page, API route and the personal favicon still run it.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|brand/|brand-logo/|app-icons/|api/platform-logo|api/company-signin-logo/|sw\\.js).*)"],
};

