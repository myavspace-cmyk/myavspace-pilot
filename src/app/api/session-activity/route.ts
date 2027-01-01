import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ADMIN_DEFAULT_MINUTES, autoLogoutCookie, COOKIE_MAX_AGE, LAST_ACTIVE_COOKIE, savedMinutes } from "@/lib/auto-logout";

// Auto logout: GET says whether this session is still signed in. POST also records activity, using the server's clock.
// The proxy runs first and has already ended a session that was inactive too long, so neither can bring one back.
const noStore = { "Cache-Control": "no-store" };

async function signedInUser() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  return user;
}

export async function GET() {
  const user = await signedInUser();
  return NextResponse.json({ signedIn: !!user }, { status: user ? 200 : 401, headers: noStore });
}

export async function POST(request: Request) {
  const user = await signedInUser();
  if (!user) return NextResponse.json({ signedIn: false }, { status: 401, headers: noStore });
  const jar = await cookies();
  const name = autoLogoutCookie(user.id);
  let minutes = savedMinutes(jar.get(name)?.value);
  if (!minutes) {
    // Administrators can't be on Off: their page asks for the default. This can only ever shorten a session.
    const body = (await request.text().catch(() => "")).slice(0, 200);
    if (/"adminDefault"\s*:\s*true/.test(body)) minutes = ADMIN_DEFAULT_MINUTES;
  }
  if (minutes) {
    const opts = { path: "/", maxAge: COOKIE_MAX_AGE, sameSite: "lax" as const, httpOnly: true, secure: process.env.NODE_ENV === "production" };
    jar.set(name, String(minutes), opts);
    jar.set(LAST_ACTIVE_COOKIE, String(Date.now()), opts);
  }
  return NextResponse.json({ signedIn: true }, { headers: noStore });
}
