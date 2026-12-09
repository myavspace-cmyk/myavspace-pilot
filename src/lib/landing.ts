// Shape of the public landing page content (MAVS Admin > Content Management > Landing page).
export type Category = { key: string; title: string; desc: string; icon: string; image: string; image_alt: string; link: string; show: boolean };
export type LandingContent = {
  hero: { title1: string; title2: string; tagline: string; body: string; image: string; image_alt: string; join_label: string; login_label: string;
    phone1_image: string; phone2_image: string; show_phones: boolean };
  banner: { show: boolean; text: string; link: string; link_label: string };
  explore: { show: boolean; title: string; subtitle: string; categories: Category[] };
  ecosystem: { show: boolean; nodes: string[] };
  join: { show: boolean; title1: string; title2: string; subtitle: string; body: string; benefits: string[]; cta_label: string };
  strip: { show: boolean; images: { image: string; alt: string; label: string }[] };
  footer: { about: string; social: Record<string, string>; copyright: string };
  login?: LoginLook;
  pages?: string[];
  contact?: { support_email: string | null; support_phone: string | null; website_url: string | null };
};
export const NODE_ICONS = ["video", "users", "speaker", "briefcase", "sparkles", "truck", "rigging", "building"];
export const STRIP_ICONS = ["video", "sparkles", "users", "truck", "speaker", "rigging"];

// Login page look (Content Management > Landing page > Login page).
export type LoginLook = { image: string; darkness: number; logo: string; heading: string; subtitle: string; slogan: string;
  providers: { google?: boolean; apple?: boolean; azure?: boolean } };
export const LOGIN_DEFAULT: LoginLook = { image: "/brand/hero-live-events.webp", darkness: 75, logo: "", heading: "Welcome Back",
  subtitle: "Log in to your MyAVSpace account.", slogan: "Connect. Collaborate. Create.", providers: {} };
