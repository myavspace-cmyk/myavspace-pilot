// Technician profile: shapes returned by pro_profile(), labels and media URLs.
export type ProPos = { position_id: string; acronym: string; title: string; department: string; dept_order: number; level: string | null; years: number | null;
  is_preferred: boolean; verified: boolean; evaluated: boolean };
export type ProCert = { id: string; name: string; issuer: string | null; issued_on: string | null; expires_on: string | null; status: string; has_doc: boolean; category: string };
export type ProExp = { id: string; kind: string; title: string; company: string | null; location: string | null; start_on: string | null; end_on: string | null; current: boolean; description: string | null };
export type ProItem = { id: string; title: string; description: string | null; category: string | null; positions: string[]; equipment: string | null; project_on: string | null;
  client: string | null; hide_client: boolean; media_path: string | null; media_kind: "image" | "video" | null; link_url: string | null; featured: boolean; sort: number;
  moderated_at: string | null; moderated_reason: string | null };
export type ProReview = { id: string; org: string; event: string | null; date: string; overall: number; comment: string | null; scores: Record<string, number> };
export type ProAvail = { status: string | null; hidden?: boolean; weekdays?: number[]; shifts?: string[]; dates?: { d: string; kind: string; note?: string | null }[];
  booked?: { d: string; event?: string; event_id?: string; position?: string }[] };
export type Privacy = { visibility: string; email: boolean; phone: boolean; rates: boolean; availability: boolean; experience: boolean; portfolio: boolean; reviews: boolean };
export type Pro = {
  id: string; slug: string; viewer: "self" | "admin" | "member" | "public"; visibility: string; name: string; role_title: string | null;
  city: string | null; state: string | null; years: number | null; languages: string[]; work_authorized: boolean | null; bio: string | null; website: string | null;
  avatar: string | null; avatar_pos: string; cover: string | null; cover_is_default: boolean; cover_pos: string;
  travel_ready: string | null; travel_radius: number | null; service_areas: string[]; account_verified: boolean; background_check: string;
  positions: ProPos[]; skills: { name: string; category: string }[]; certs: ProCert[];
  email?: string | null; phone?: string | null; day_rate?: number | null; hourly_rate?: number | null;
  experience?: ProExp[]; resume?: string | null; resume_name?: string | null; portfolio?: ProItem[]; availability: ProAvail;
  reviews?: { count: number; completed: number; avg: Record<string, number> | null; items: ProReview[] };
  privacy?: Privacy; visibility_cap?: string | null; moderated?: string | null; completion?: { pct: number; items: { key: string; done: boolean }[] };
  missing_required?: string[]; paid?: boolean; paid_features?: string[]; free_portfolio_limit?: number; avail_weekdays?: number[];
};

const SB = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const mediaUrl = (path: string | null | undefined) => (!path ? null : /^(\/|https:\/\/)/.test(path) ? path : `${SB}/storage/v1/object/public/profile-media/${path.split("/").map(encodeURIComponent).join("/")}`);
export const DEFAULT_COVER = "/brand/hero-live-events.webp";
export const coverUrl = (p: Pick<Pro, "cover">) => mediaUrl(p.cover) ?? DEFAULT_COVER;

export const TRAVEL: Record<string, string> = { local_only: "Local work only", regional: "Regional travel", national: "Travels nationwide", international: "Travels internationally" };
export const AVAIL: Record<string, string> = { available: "Available for work", limited: "Limited availability", unavailable: "Unavailable" };
export const EXP_KIND: Record<string, string> = { employer: "Employer", freelance: "Freelance", corporate: "Corporate event", concert: "Concert", festival: "Festival",
  broadcast: "Broadcast / livestream", touring: "Touring", other: "Other" };
export const CATEGORY: Record<string, string> = { corporate: "Corporate", concert: "Concert", festival: "Festival", broadcast: "Broadcast / livestream", touring: "Touring",
  theater: "Theater", worship: "House of worship", sports: "Sports", conference: "Conference", other: "Other" };
export const SHIFTS: Record<string, string> = { day: "Days", evening: "Evenings", overnight: "Overnights", weekend: "Weekends" };
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const SCORE: [string, string][] = [["technical", "Technical knowledge"], ["professionalism", "Professionalism"], ["punctuality", "Punctuality"],
  ["communication", "Communication"], ["teamwork", "Teamwork"], ["reliability", "Reliability"]];
export const COMPLETION: Record<string, [string, string]> = {
  photo: ["Profile picture", "photo"], professional: ["Professional information", "edit-profile"], about: ["About Me", "edit-about"],
  preferred: ["Preferred position", "skills"], skills: ["Skills", "skills"], experience: ["Experience", "experience"], portfolio: ["Portfolio", "portfolio"],
  availability: ["Availability", "availability"], service_area: ["Service area", "edit-area"],
};
export const REQUIRED: Record<string, string> = { full_name: "full name", photo: "profile picture", preferred_position: "preferred position", city: "city",
  about: "About Me (40+ characters)", years_experience: "years of experience", service_area: "service area" };
export const TABS = [["overview", "Overview"], ["experience", "Experience"], ["skills", "Skills & Certs"], ["portfolio", "Portfolio"], ["reviews", "Reviews"], ["availability", "Availability"]] as const;

export const place = (p: Pick<Pro, "city" | "state">) => {
  const c = (p.city ?? "").trim(); const s = (p.state ?? "").trim();
  if (!c) return s; if (!s || c.toLowerCase().endsWith(s.toLowerCase())) return c; return `${c}, ${s}`;
};
export const monthYear = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "");
export const fullDate = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
export const preferredOf = (p: Pro) => p.positions.find((x) => x.is_preferred) ?? null;
export const headline = (p: Pro) => { const pr = preferredOf(p); return pr ? pr.title : (p.role_title ?? "").trim() || null; };
