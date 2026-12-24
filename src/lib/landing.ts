import { featureOn } from "@/lib/flags";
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

// ---- Built-in photography, the Warehouse Management category and the network diagram (no database change).
// Photos live in /public/brand (the folder landing_check accepts), so an admin can also pick them by path. An uploaded
// photo always wins; the built-in one only fills an empty spot.
export type Photo = { src: string; srcSet: string };
const photo = (n: string): Photo => ({ src: `/brand/lp-${n}-800.webp`, srcSet: `/brand/lp-${n}-480.webp 480w, /brand/lp-${n}-800.webp 800w` });
export const CATEGORY_PHOTOS: Record<string, Photo> = {
  crew: photo("cat-crew"), equipment: photo("cat-equipment"), transport: photo("cat-transport"), warehouse: photo("cat-warehouse"),
  staging: photo("cat-staging"), event_services: photo("cat-event-services"), business: photo("cat-business"), venues: photo("cat-venues"), repair: photo("cat-repair"),
};
const STRIP_PHOTOS: [RegExp, Photo][] = [
  [/camera|video|filming|broadcast/i, photo("strip-cameras")], [/screen|led|projection/i, photo("strip-screens")], [/stage|rigging|truss/i, photo("strip-stages")],
  [/warehouse|inventory|storage/i, photo("strip-warehouse")], [/transport|truck|logistic|freight/i, photo("strip-transportation")],
  [/equipment|gear|rental|lighting|audio/i, photo("strip-equipment")], [/conference|meeting|event|venue/i, photo("strip-conferences")],
  [/crew|team|people|staff|professional/i, photo("strip-crew")],
];
/** Built-in photo for a photo-strip cell: matched on its label, otherwise by position. */
export const stripPhoto = (label: string, i: number): Photo => STRIP_PHOTOS.find(([re]) => re.test(label))?.[1] ?? STRIP_PHOTOS[i % STRIP_PHOTOS.length][1];

/** Warehouse Management is its own category (Transportation & Logistics stays). Its link goes to the warehouse tools that
 *  production companies already have (inventory, kits, shortage check), so it is not labelled "Coming soon". */
export const WAREHOUSE_CATEGORY: Category = { key: "warehouse", title: "Warehouse Management",
  desc: "AV inventory, kits and road cases in one place, with gear shortages flagged before each show. For production company warehouses.",
  icon: "warehouse", image: "", image_alt: "", link: "/warehouse", show: true };
/** Categories with Warehouse Management added (after Transportation & Logistics) when a saved document doesn't have it yet.
 *  Once an admin saves the draft it is stored like any other category and can be edited, reordered or hidden. */
export function categoriesOf(c: Pick<LandingContent, "explore">): Category[] {
  const cats = (c.explore?.categories ?? []).slice(0, 12);
  if (cats.some((x) => x.key === WAREHOUSE_CATEGORY.key) || cats.length >= 12) return cats;
  const at = cats.findIndex((x) => x.key === "transport");
  return at < 0 ? [...cats, WAREHOUSE_CATEGORY] : [...cats.slice(0, at + 1), WAREHOUSE_CATEGORY, ...cats.slice(at + 1)];
}

/** Network diagram: the admin's labels (up to 8, keeping their original icons), with Warehouse Management and a single
 *  Transportation & Logistics node always present. A label that is just "Transportation" (or just "Logistics") is shown
 *  as the combined "Transportation & Logistics"; a label that already names both is kept as written. A missing one is
 *  added next to its closest neighbour. At most 10 nodes, never a separate Logistics node. */
export const TRANSPORT_LOGISTICS = "Transportation & Logistics";
export const ECO_REQUIRED = [
  { label: "Warehouse Management", icon: "warehouse", has: /warehouse/i, after: /equipment|gear|rental/i },
  { label: TRANSPORT_LOGISTICS, icon: "truck", has: /transport|logistic/i, after: /warehouse/i },
];
const combine = (label: string) => /^\s*(transportation|transport|logistics)\s*$/i.test(label) ? TRANSPORT_LOGISTICS : label;
export function ecosystemOf(nodes: string[]): { label: string; icon: string }[] {
  const out = nodes.filter((n) => typeof n === "string" && n.trim()).slice(0, 8).map((label, i) => ({ label: combine(label), icon: NODE_ICONS[i] ?? "sparkles" }))
    // Separate "Transportation" and "Logistics" labels become one node.
    .filter((n, i, all) => n.label !== TRANSPORT_LOGISTICS || all.findIndex((x) => x.label === TRANSPORT_LOGISTICS) === i);
  for (const r of ECO_REQUIRED) {
    if (out.some((n) => r.has.test(n.label))) continue;
    const at = out.findIndex((n) => r.after.test(n.label));
    out.splice(at < 0 ? out.length : at + 1, 0, { label: r.label, icon: r.icon });
  }
  return out;
}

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
export const ROLE_ICONS: Record<string, string> = { planner: "briefcase", production: "video", labor_dept: "building", labor_provider: "users", freelancer: "speaker", internal: "rigging", warehouse: "warehouse", rental: "truck" };
export const LIMITS = { roleBenefits: 6, rolePlanned: 3, steps: 6, text: 240 };

// Every benefit below is something the pilot app does today (checked against its pages and actions); anything not built
// yet goes under "planned" and is labelled as such on the page.
export const PLATFORM_DEFAULT: Platform = {
  pilot: { show: true, text: "MyAVSpace is in a limited pilot. Billing is off: nobody is charged and no payments run through MyAVSpace. Joining doesn't guarantee work, and every company, person and show in the pilot is fictional." },
  roles: { show: true, title: "Built for every team on the show", subtitle: "Planners, production companies, labor providers and freelancers sign up directly. Departments and in-house staff are roles inside a production company; renting out gear is a company option.", cards: [
    { key: "planner", title: "Event planners", who: "Agencies and in-house teams who plan meetings, conferences and live events.", show: true,
      benefits: ["Send briefs and compare quotes from production companies", "Approve quotes and track changes", "See the show schedule as it's staffed", "Share documents and files on one show page", "Work with your production partner in one place"], planned: [] },
    { key: "production", title: "AV production companies", who: "Companies that design, staff and run the show.", show: true,
      benefits: ["Answer planner requests and send quotes", "Run show schedules and day-of sheets", "Build gear lists and spot warehouse shortages", "Request crew by position, room and call time", "Assign checklists to your project managers"], planned: ["Client directory"] },
    { key: "labor_dept", title: "Labor departments", who: "The labor desk inside a production company. Join your company's account and an admin puts you in the Labor department.", show: true,
      benefits: ["Receive staffing requests from your producers", "Coordinate in-house and freelance crew", "Send offers and track confirmations", "Review and approve worked hours"], planned: [] },
    { key: "labor_provider", title: "Labor providers", who: "Companies that supply crew to production companies.", show: true,
      benefits: ["Keep your crew roster in one place", "Receive work routed by production companies", "Post open shifts as gigs", "Send offers and run the crew schedule", "Track hours for billing"], planned: [] },
    { key: "freelancer", title: "Freelance technicians", who: "Independent AV crew who work for labor providers.", show: true,
      benefits: ["Find open gigs and apply", "Answer booking offers and call changes", "Keep your profile and availability current", "Log hours and send invoices", "Prove your skills with quizzes and evaluations"], planned: [] },
    { key: "internal", title: "In-house staff", who: "Employees and technicians of a production company. Join your company's account and an admin confirms you.", show: true,
      benefits: ["See your assignments and schedule", "Open show sheets and documents", "Get updates when calls change", "Record hours and look back at past shows"], planned: [] },
    { key: "warehouse", title: "Warehouse teams", who: "The warehouse inside a production company. Join your company's account and an admin puts you in the Warehouse department.", show: true,
      benefits: ["Keep AV inventory, kits and road cases in one place", "Build and update gear lists for each show", "See shortages flagged before each show", "Track what's out and check gear back in after wrap"], planned: [] },
    { key: "rental", title: "Rental companies", who: "Not a separate account: any production company can turn on \"We rent gear\" and rent to other companies.", show: true,
      benefits: ["Receive rental requests from other production companies", "Send offers and agree the details", "Mark gear delivered and returned", "Request gear yourself when a show runs short"], planned: [] },
  ] },
  workflow: { show: true, title: "The connected event lifecycle", subtitle: "Every show moves through the same six stages, and every team works from the same details.", note: "Every path is flexible: a production company can staff a show with its own crew, use its labor department, or route it to a labor provider.", steps: [
    { title: "Discover", body: "Planners find production companies; companies find crew and rental partners." },
    { title: "Plan", body: "A brief becomes quotes, an approved plan and tracked changes." },
    { title: "Prepare", body: "Gear lists, kits, rentals and crew requests come together." },
    { title: "Execute", body: "Crew confirm calls and work the show from the same schedule." },
    { title: "Complete", body: "Hours are approved and invoices recorded against the show." },
    { title: "Grow", body: "Notes, skills and relationships carry over to the next show." },  ] },
};

// Today's defaults (landing_vision off). Kept verbatim from main so switching off restores the current page exactly.
export const PLATFORM_DEFAULT_CURRENT: Platform = {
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
  const D = featureOn("landing_vision") ? PLATFORM_DEFAULT : PLATFORM_DEFAULT_CURRENT;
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
  hero: { title1: "ONE INDUSTRY. ONE CONNECTED ECOSYSTEM.", title2: "ENDLESS POSSIBILITIES.", tagline: "Connect. Plan. Resource. Execute. Manage. Grow.",
    body: "Connecting the people, companies, resources and opportunities behind live events, from the first conversation to the final payment." },
  join: { title1: "JOIN THE CONNECTED", title2: "LIVE EVENTS INDUSTRY", subtitle: "A limited pilot while we build with our first companies and crew.",
    body: "Event planners, production companies, labor providers and freelancers can sign up. Labor departments, warehouse teams and in-house staff join their production company's account, and an admin confirms them. Billing is off during the pilot.",
    benefits: ["One show page shared by every team", "Quotes, schedules, gear and rentals in one place", "Staffing from request to confirmed crew", "Hours and invoices tracked to the show", "Help shape what the industry builds next"] },
  ecosystem: { nodes: ["Planners", "Production", "Labor departments", "Labor providers", "Freelancers", "In-house staff", "Gear & rentals", "Venues"] }, // + Warehouse Management and Transportation & Logistics (ecosystemOf)
};
