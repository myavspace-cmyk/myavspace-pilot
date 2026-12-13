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
  contact?: { support_email: string | null; support_phone: string | null; website_url: string | null; registration_open?: boolean; registration_closed_message?: string | null };
  pilot?: unknown; roles?: unknown; workflow?: unknown;
  /** Draft-only: the text "Load suggested copy" replaced, so an admin can undo it. Never rendered. */
  previous_copy?: unknown;
};
export const NODE_ICONS = ["video", "users", "speaker", "briefcase", "sparkles", "truck", "rigging", "building"];
export const STRIP_ICONS = ["video", "sparkles", "users", "truck", "speaker", "rigging"];

// Login page look (Content Management > Landing page > Login page).
export type LoginLook = { image: string; darkness: number; logo: string; heading: string; subtitle: string; slogan: string;
  providers: { google?: boolean; apple?: boolean; azure?: boolean } };
export const LOGIN_DEFAULT: LoginLook = { image: "/brand/hero-live-events.webp", darkness: 75, logo: "", heading: "Welcome Back",
  subtitle: "Log in to your MyAVSpace account.", slogan: "Connect. Collaborate. Create.", providers: {} };

// ---- Platform sections (landing redesign). Stored in the same landing JSON (no database change): content saved before
// these existed falls back to the defaults below, so the page is complete either way and admins can edit every word.
export type RoleCard = { key: string; title: string; who: string; benefits: string[]; planned: string[]; show: boolean };
export type FlowStep = { title: string; body: string };
export type Platform = {
  pilot: { show: boolean; text: string };
  roles: { show: boolean; title: string; subtitle: string; cards: RoleCard[] };
  workflow: { show: boolean; title: string; subtitle: string; steps: FlowStep[]; note: string };
};
export const ROLE_ICONS: Record<string, string> = { planner: "briefcase", production: "video", labor_dept: "building", labor_provider: "users", freelancer: "speaker", internal: "rigging" };
export const LIMITS = { roleBenefits: 6, rolePlanned: 3, steps: 6, text: 240 };

// Every benefit below is something the pilot app does today (checked against its pages and actions); anything not built
// yet goes under "planned" and is labelled as such on the page.
export const PLATFORM_DEFAULT: Platform = {
  pilot: { show: true, text: "MyAVSpace is in a limited pilot. Billing is off: nobody is charged and no payments run through MyAVSpace. Joining doesn't guarantee work, and every company, person and show in the pilot is fictional." },
  roles: { show: true, title: "Built for every team on the show", subtitle: "Six kinds of accounts, one shared show. Each team sees what it needs and nothing it shouldn't.", cards: [
    { key: "planner", title: "Event planners", who: "Agencies and in-house teams who plan meetings, conferences and live events.", show: true,
      benefits: ["Send briefs and compare quotes from production companies", "Approve quotes and track changes", "See the show schedule as it's staffed", "Share documents and files on one show page", "Work with your production partner in one place"], planned: [] },
    { key: "production", title: "AV production companies", who: "Companies that design, staff and run the show.", show: true,
      benefits: ["Answer planner requests and send quotes", "Run show schedules and day-of sheets", "Build gear lists and spot warehouse shortages", "Request crew by position, room and call time", "Assign checklists to your project managers"], planned: ["Client directory"] },
    { key: "labor_dept", title: "Labor departments", who: "The crew desk inside a production company. Joins by invitation from the company.", show: true,
      benefits: ["Receive staffing requests from your producers", "Coordinate in-house and freelance crew", "Send offers and track confirmations", "Review and approve worked hours"], planned: [] },
    { key: "labor_provider", title: "Labor providers", who: "Companies that supply crew to production companies.", show: true,
      benefits: ["Keep your crew roster in one place", "Receive work routed by production companies", "Post open shifts as gigs", "Send offers and run the crew schedule", "Track hours for billing"], planned: [] },
    { key: "freelancer", title: "Freelance technicians", who: "Independent AV crew who work for labor providers.", show: true,
      benefits: ["Find open gigs and apply", "Answer booking offers and call changes", "Keep your profile and availability current", "Log hours and send invoices", "Prove your skills with quizzes and evaluations"], planned: [] },
    { key: "internal", title: "In-house staff", who: "Employees and technicians of a production company. Join by invitation from the company.", show: true,
      benefits: ["See your assignments and schedule", "Open show sheets and documents", "Get updates when calls change", "Record hours and look back at past shows"], planned: [] },
  ] },
  workflow: { show: true, title: "From the first quote to the final strike", subtitle: "One show moves through every team, and everyone works from the same details.", note: "Every path is flexible: a production company can staff a show with its own crew, use its labor department, or route it to a labor provider.", steps: [
    { title: "Planner", body: "Sends a brief, compares quotes and approves one." },
    { title: "Production company", body: "Builds the gear list, schedule and staffing plan." },
    { title: "Labor department, provider or internal team", body: "Finds crew and sends booking offers." },
    { title: "Crew", body: "Confirms the call, works the show and logs hours." },
    { title: "Completion", body: "Hours approved, invoices recorded, notes kept for next time." },
  ] },
};

const str = (v: unknown, max: number, d = "") => (typeof v === "string" ? v.slice(0, max) : d);
const strs = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, n).map((x) => x.slice(0, max)) : []);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);

/** The platform sections of a landing document, filled from the defaults and clamped to safe sizes. Text is plain
 *  (rendered as text, never HTML). The six account types always appear in the same order; extra keys are ignored. */
export function platformOf(c: Partial<Record<keyof Platform, unknown>>): Platform {
  const D = PLATFORM_DEFAULT;
  const p = (c.pilot ?? {}) as Partial<Platform["pilot"]>;
  const r = (c.roles ?? {}) as Partial<Platform["roles"]>;
  const w = (c.workflow ?? {}) as Partial<Platform["workflow"]>;
  const byKey = new Map((Array.isArray(r.cards) ? r.cards : []).filter((x) => x && typeof x === "object").map((x) => [x.key, x]));
  return {
    pilot: { show: bool(p.show, D.pilot.show), text: str(p.text, LIMITS.text, D.pilot.text) },
    roles: { show: bool(r.show, D.roles.show), title: str(r.title, 80, D.roles.title), subtitle: str(r.subtitle, 200, D.roles.subtitle),
      cards: D.roles.cards.map((d) => { const x = byKey.get(d.key); return x ? { key: d.key, title: str(x.title, 40, d.title) || d.title, who: str(x.who, 160, d.who),
        benefits: strs(x.benefits, LIMITS.roleBenefits, 90), planned: strs(x.planned, LIMITS.rolePlanned, 90), show: bool(x.show, true) } : d; }) },
    workflow: { show: bool(w.show, D.workflow.show), title: str(w.title, 80, D.workflow.title), subtitle: str(w.subtitle, 200, D.workflow.subtitle), note: str(w.note, LIMITS.text, D.workflow.note),
      steps: Array.isArray(w.steps) ? w.steps.filter((s) => s && typeof s === "object" && str(s.title, 60)).slice(0, LIMITS.steps).map((s) => ({ title: str(s.title, 60), body: str(s.body, 160) })) : D.workflow.steps },
  };
}

/** Suggested copy for the existing hero and Join sections (an admin loads it into the draft, previews and publishes). */
export const SUGGESTED_COPY = {
  hero: { title1: "FROM THE FIRST QUOTE", title2: "TO THE FINAL STRIKE", tagline: "One platform. Every team. Every event.",
    body: "MyAVSpace connects live event planning, production, staffing, scheduling and execution, so planners, production companies, labor teams and crew all work from the same show." },
  join: { title1: "JOIN THE", title2: "MYAVSPACE PILOT", subtitle: "A limited pilot while we build with our first companies and crew.",
    body: "Planners, production companies, labor providers and freelancers can sign up. Labor departments and in-house staff join by invitation from their company. Billing is off during the pilot.",
    benefits: ["One show page shared by every team", "Quotes, schedules and gear lists in one place", "Staffing from request to confirmed crew", "Hours and invoices tracked to the show", "Notes that carry over to the next show"] },
  ecosystem: { nodes: ["Planners", "Production", "Labor departments", "Labor providers", "Freelancers", "In-house staff", "Gear & rentals", "Venues"] },
};
