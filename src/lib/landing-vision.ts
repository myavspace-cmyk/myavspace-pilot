// Long-term vision sections of the public landing page (no database change; built-in copy).
// Rule: anything under "today" is something the pilot app does now (checked against its pages and actions on
// 2026-12-13); everything else is labelled as being built or as future vision on the page.
export type Pillar = { key: string; title: string; icon: string; body: string; today: string };
export type Challenge = { problem: string; answer: string; today: string; building: string };
export type FutureItem = { title: string; body: string };

export const POSITIONING = "MyAVSpace — The Connected Live Events Industry";

export const CONNECTED = {
  title: "An Entire Industry. Finally Connected.",
  body: "Live events depend on planners, production companies, labor teams, freelancers, warehouses and rental partners who rarely share the same tools. MyAVSpace brings them onto one connected platform, so every show runs on the same details.",
  pillars4: [
    { title: "People", body: "Planners, producers, crew leads, technicians and office teams." },
    { title: "Companies", body: "Agencies, production companies, labor providers and rental partners." },
    { title: "Resources", body: "Crew, gear, kits, rentals, documents and schedules." },
    { title: "Opportunities", body: "Quote requests, gigs, jobs and new working relationships." },
  ],
};

export const PILLARS: Pillar[] = [
  { key: "connect", title: "Connect", icon: "users", body: "Find the right companies and people, and work with them on the same show.", today: "Find AV companies and freelancers; public professional profiles" },
  { key: "plan", title: "Plan", icon: "briefcase", body: "Turn a brief into an approved plan, with changes tracked as they happen.", today: "Briefs, quotes and approvals; change requests with proposals" },
  { key: "resource", title: "Resource", icon: "warehouse", body: "Line up crew, gear and rentals without chasing spreadsheets.", today: "Staffing requests and offers; gear lists, kits and rentals between companies" },
  { key: "execute", title: "Execute", icon: "rigging", body: "Keep every team on the same schedule from load-in to strike.", today: "Show schedules, call changes, day-of pages and sign-in sheets" },
  { key: "manage", title: "Manage", icon: "check", body: "Close out the show with hours, invoices and records in one place.", today: "Worked hours, invoices, checklists and shared documents" },
  { key: "grow", title: "Grow", icon: "star", body: "Build skills, reputation and relationships that carry to the next show.", today: "Jobs board, classes, skills quizzes, evaluations and show notes" },
];

export const DIFFERENT = {
  title: "Why MyAVSpace is different",
  subtitle: "We started from the problems people in live events deal with every week. Here is what we do about each one today, and what we are building next.",
  challenges: [
    { problem: "Uncertain freelancer bookings and unclear rates", answer: "Clear offers and confirmations",
      today: "Booking offers with position, date and call time; your rates on your profile", building: "Rate details on every offer" },
    { problem: "Disconnected labor, equipment and production work", answer: "One show for every team",
      today: "Staffing, gear lists and schedules on the same show page", building: "Labor and equipment kept in sync automatically" },
    { problem: "Too much administrative work", answer: "Fewer handoffs",
      today: "Requests, offers, hours and invoices that follow the show", building: "More of the paperwork filled in for you" },
    { problem: "Poor connectivity at the show site", answer: "What the crew needs, ready to go",
      today: "Day-of pages and printable sign-in sheets", building: "Offline show-site operations" },
    { problem: "Undocumented last-minute scope changes", answer: "Changes on the record",
      today: "Change requests with proposals, approvals and history", building: "Live change orders with client approval on site" },
    { problem: "Scattered professional identities", answer: "One professional profile",
      today: "Profile with skills, positions, availability and earned quiz badges", building: "Portable identity with verified credentials" },
    { problem: "Limited collaboration between companies", answer: "Shared shows across companies",
      today: "Planners, production companies, labor providers and crew on one show", building: "An industry-wide marketplace" },
    { problem: "Disconnected invoicing and payments", answer: "Billing tied to the work",
      today: "Approved hours and invoices recorded against the show (no payments run during the pilot)", building: "Connected payments and financial tools" },
  ] as Challenge[],
};

export const FUTURE = {
  title: "The Future We Are Building",
  subtitle: "Our long-term vision for the platform. These capabilities are not available yet; we share them so you know where we are going and can help shape them.",
  items: [
    { title: "Offline show-site operations", body: "Schedules, sheets and check-ins that keep working when the venue Wi-Fi doesn't." },
    { title: "Portable professional identity", body: "Verified credentials and work history that travel with you between companies." },
    { title: "Live change orders and client approvals", body: "Scope changes priced, approved and recorded on site, as they happen." },
    { title: "Intelligent labor and equipment sync", body: "Crew and gear plans that update together when the show changes." },
    { title: "Financial connectivity", body: "Invoices and payments connected across planners, companies and crew." },
    { title: "Venue intelligence", body: "Shared knowledge about venues: docks, power, rigging points and house rules." },
    { title: "AI-powered production planning", body: "Help turning a brief into gear, crew and schedule plans." },
    { title: "Education and career development", body: "Learning paths and credentials that grow with your career." },
    { title: "Industry-wide marketplace", body: "One place to find crew, gear, services and work across the industry." },
    { title: "Industry intelligence and analytics", body: "Insight into demand, rates and trends to plan with confidence." },
  ] as FutureItem[],
};

export const COMMITMENT = {
  title: "Our Commitment to the Industry",
  body: "MyAVSpace is being built with the people who make live events happen. As we grow, we hold ourselves to a few promises.",
  points: [
    "We say clearly what works today and what is still being built.",
    "Each company's information stays with that company; teams see only what they need.",
    "We design for the people doing the work: crew, coordinators and office teams alike.",
    "We build with pilot companies and crew, and their feedback decides what comes next.",
    "Nobody is charged during the pilot.",
  ],
};
