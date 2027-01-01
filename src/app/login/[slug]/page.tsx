import { notFound } from "next/navigation";
import AuthShell, { loginLook } from "../AuthShell";
import LoginForm from "../LoginForm";
import SignedOutNotice from "@/app/SignedOutNotice";
import { sendSignInLink, signInWithPassword } from "../actions";
import { featureOn } from "@/lib/flags";
import { createClient } from "@/lib/supabase/server";
import { normalizeHex, tokens } from "@/lib/brand";
import { validSlug, type CompanySignin } from "@/lib/company-signin";

export const dynamic = "force-dynamic";

// A company's own sign-in page (Company Admin, phase 1): the same sign-in as /login, shown with the company's logo,
// color and name and "Powered by MyAVSpace". Only exists while the company's admin has it on and the company is on a
// paid plan (company_signin_public); otherwise this address is simply not found.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = featureOn("company_admin") && validSlug(slug) ? await load(slug) : null;
  return { title: c ? `Sign in · ${c.name}` : "Log in · MyAVSpace", robots: { index: false } };
}
async function load(slug: string): Promise<CompanySignin | null> {
  const sb = await createClient();
  const { data, error } = await sb.rpc("company_signin_public", { p_slug: slug });
  return !error && data && typeof data === "object" && typeof (data as CompanySignin).name === "string" ? (data as CompanySignin) : null;
}

export default async function CompanyLogin({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  if (!featureOn("company_admin")) notFound();
  const { slug } = await params;
  if (!validSlug(slug)) notFound();
  const [c, look, sp] = await Promise.all([load(slug), loginLook(), searchParams]);
  if (!c) notFound();
  const hex = normalizeHex(c.color);
  const t = hex ? tokens(hex, "dark") : null;
  return (
    <AuthShell look={look} heading={`Sign in to ${c.name}`} subtitle={c.slogan ?? undefined}
      company={{ name: c.name, logo: c.logo_version > 0 ? `/api/company-signin-logo/${slug}?v=${c.logo_version}` : null, accent: t ? { pri: t.pri, onpri: t.onpri } : null }}>
      <SignedOutNotice />
      {sp.err && <p className="lg-msg lg-err" role="alert" data-testid="login-error">{sp.err}</p>}
      {sp.sent && <p className="lg-msg lg-ok" role="status">Check {sp.email} for a sign-in link. Open it in this same browser.</p>}
      <LoginForm email={sp.email ?? ""} login={signInWithPassword} link={sendSignInLink} from={`/login/${slug}`} />
      <a href="/forgot-password" className="lg-btn lg-ghost">FORGOT PASSWORD?</a>
    </AuthShell>
  );
}
