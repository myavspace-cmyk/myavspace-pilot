import { NextResponse, type NextRequest } from "next/server";
import { featureOn } from "@/lib/flags";
import { GROUPS_FLAG, INVITE_COOKIE, INVITE_SEEN, isToken } from "@/lib/groups";

// A shared group link. Remembers the invite for 14 days, so someone who has to sign up and wait for approval still
// lands on the group the first time they get in (src/proxy.ts sends them on). Opening a link never joins by itself.
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ok = featureOn(GROUPS_FLAG) && isToken(token);
  const res = NextResponse.redirect(new URL(ok ? "/messages/join" : "/", request.nextUrl.origin));
  if (ok) res.cookies.delete(INVITE_SEEN);
  if (ok) res.cookies.set(INVITE_COOKIE, token, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/", maxAge: 14 * 86400 });
  return res;
}
