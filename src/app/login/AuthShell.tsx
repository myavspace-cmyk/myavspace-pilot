import "./login.css";
import type { ReactNode } from "react";
import { createClient } from "@/lib/supabase/server";
import { LOGIN_DEFAULT, type LoginLook } from "@/lib/landing";

// Shared look for sign-in, forgot password and reset password: the landing page's AV production photo, fixed behind the page
// under a black overlay (darkness and photo set in Content Management), with the logo, heading and slogan footer.
export async function loginLook(): Promise<LoginLook> {
  const sb = await createClient();
  const { data } = await sb.rpc("landing_public");
  return { ...LOGIN_DEFAULT, ...((data as { login?: LoginLook } | null)?.login ?? {}) };
}

export default function AuthShell({ look, heading, subtitle, children }: { look: LoginLook; heading: string; subtitle?: string; children: ReactNode }) {
  const img = look.image || LOGIN_DEFAULT.image;
  const dark = Math.min(90, Math.max(40, Number(look.darkness) || 75)) / 100;
  return (
    <div className="lg">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Merriweather:wght@700;900&display=swap" precedence="default" />
      <div className="lg-bg" aria-hidden="true">
        <img src={img} alt="" decoding="async" fetchPriority="high"
          {...(img === "/brand/hero-live-events.webp" ? { srcSet: "/brand/hero-live-events-1000.webp 1000w, /brand/hero-live-events.webp 1672w", sizes: "100vw" } : {})} />
        <span style={{ background: `rgba(0,0,0,${dark})` }} />
      </div>
      <main className="lg-main">
        <a href="/" className="lg-logo-link" aria-label="MyAVSpace home"><img src={look.logo || "/brand/logo-watermark-white.png"} alt="MyAVSpace, MAVS Ventures" className="lg-logo" /></a>
        <h1 className="lg-h1">{heading}</h1>
        {subtitle && <p className="lg-sub">{subtitle}</p>}
        {children}
      </main>
      <footer className="lg-foot">
        {look.slogan && <p className="lg-slogan"><i aria-hidden="true" />{look.slogan}<i aria-hidden="true" /></p>}
        <nav aria-label="Legal" className="lg-links"><a href="/legal/privacy">Privacy Policy</a><a href="/legal/terms">Terms of Service</a><a href="/">Back to Home</a></nav>
      </footer>
    </div>
  );
}
