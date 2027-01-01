import "./login.css";
import type { CSSProperties, ReactNode } from "react";
import { createClient } from "@/lib/supabase/server";
import { LOGIN_DEFAULT, normalizeLoginLook, type LoginLook } from "@/lib/landing";

// Shared look for sign-in, forgot password and reset password.
export async function loginLook(): Promise<LoginLook> {
  const sb = await createClient();
  const { data } = await sb.rpc("landing_public");
  return normalizeLoginLook({ ...LOGIN_DEFAULT, ...((data as { login?: LoginLook } | null)?.login ?? {}) });
}

// company: a company's own sign-in link (/login/<link>): its logo and color, with "Powered by MyAVSpace" in the footer.
export default function AuthShell({ look, heading, subtitle, children, company, showSlogan = false }: { look: LoginLook; heading: string; subtitle?: string; children: ReactNode; showSlogan?: boolean;
  company?: { name: string; logo: string | null; accent: { pri: string; onpri: string } | null } }) {
  const platformLogo = !look.logo || /^\/brand-logo\/(header|watermark)(-dark)?\.png$/.test(look.logo);
  return (
    <div className="lg" style={company?.accent ? ({ "--lg-accent": company.accent.pri, "--lg-on": company.accent.onpri } as CSSProperties) : undefined} data-company={company ? "" : undefined}>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Merriweather:wght@700;900&display=swap" precedence="default" />
      <main className="lg-main">
        {company ? (company.logo ? <img src={company.logo} alt={company.name} className="lg-logo lg-co-logo" data-testid="company-signin-logo" />
            : <p className="lg-co-name" data-testid="company-signin-name">{company.name}</p>)
          : <a href="/" className="lg-logo-link" aria-label="MyAVSpace home">{platformLogo ? <>
              <img src="/brand-logo/watermark.png" alt="" className="lg-logo lg-logo-light" />
              <img src="/brand-logo/watermark-dark.png" alt="" className="lg-logo lg-logo-dark" />
            </> : <img src={look.logo} alt="MyAVSpace, MAVS Ventures" className="lg-logo" />}</a>}
        <h1 className="lg-h1">{heading}</h1>
        {subtitle && <p className="lg-sub">{subtitle}</p>}
        {children}
      </main>
      <footer className="lg-foot">
        {company ? <p className="lg-powered" data-testid="powered-by"><span>Powered by</span><img src="/brand-logo/header.png" alt="MyAVSpace" /></p>
          : showSlogan && look.slogan && <p className="lg-slogan"><i aria-hidden="true" />{look.slogan}<i aria-hidden="true" /></p>}
        <nav aria-label="Legal" className="lg-links"><a href="/legal/privacy">Privacy Policy</a><a href="/legal/terms">Terms of Service</a><a href="/">Back to Home</a></nav>
      </footer>
    </div>
  );
}
