import AuthShell, { loginLook } from "../../login/AuthShell";
import FinishLink from "./FinishLink";

export const metadata = { title: "Continue to MyAVSpace", referrer: "no-referrer" as const };
export const dynamic = "force-dynamic";

// Where emailed links land when they weren't opened in the browser that asked for them (src/lib/supabase/email-link.ts).
export default async function Finish() {
  return (
    <AuthShell look={await loginLook()} heading="Almost there" subtitle="Finish signing in from your email">
      <FinishLink />
    </AuthShell>);
}
