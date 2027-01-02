import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { completeEmailVerification, isEmailVerified } from "@/lib/email-verification";

// Token-hash links (works across browsers) once the Supabase email templates point here.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  if (token_hash && type) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash, type });
    if (!error) {
      if (type === "recovery") return NextResponse.redirect(`${origin}/reset-password`);
      const { data: { user } } = await supabase.auth.getUser();
      if (user?.email && !(await isEmailVerified(supabase))) {
        const r = await completeEmailVerification(supabase, user.email);
        if (!r.ok && r.needsPassword) return NextResponse.redirect(`${origin}/reset-password?verify=1`);
      }
      return NextResponse.redirect(`${origin}/`);
    }
  }
  return NextResponse.redirect(`${origin}/login?err=${encodeURIComponent("That sign-in link is no longer valid. Request a new one.")}`);
}
