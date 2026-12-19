// Long-term vision sections of the public landing page (built-in copy; no database change).
// Rule: every "today" line describes something the pilot app does now (checked against its pages and actions on
// 2026-12-13). Anything not built yet appears only as "next" in DIFFERENT or in the FUTURE section, whose introduction
// says it is vision; tests/unit/landing.render.test.mjs keeps future capabilities out of every "today" claim.
export type Pillar = { key: string; title: string; icon: string; body: string; today: string };
export type Challenge = { problem: string; answer: string; today: string; next: string };
export type FutureItem = { topic: string; title: string; body: string };

export const POSITIONING = "MyAVSpace — The Connected Live Events Industry";

// How each landing account card relates to sign-up (src/app/signup) and company roles (src/app/team, set_org_rentals).
export const JOIN_PATH: Record<string, string> = {
  planner: "Sign up as a company", production: "Sign up as a company", labor_provider: "Sign up as a company",
  freelancer: "Sign up as a freelancer",
  labor_dept: "Role in a production company", warehouse: "Role in a production company", internal: "Role in a production company",
  rental: "Option for production companies",
};

export const CONNECTED = {
  title: "An Entire Industry. Finally Connected.",
  body: "Every show brings together planners, production companies, labor teams, freelancers, warehouses and rental partners. MyAVSpace gives them one place to meet, plan and deliver, so great work leads to the next opportunity.",
  pillars4: [
    { title: "People", body: "Planners, producers, coordinators and the technicians who make the show happen." },
    { title: "Companies", body: "Agencies, production companies, labor providers and rental partners working as one team." },
    { title: "Resources", body: "Crew, gear, kits and documents, ready when the show needs them." },
    { title: "Opportunities", body: "New clients, new gigs and new partners, found through the work you already do." },
  ],
};

export const PILLARS: Pillar[] = [
  { key: "connect", title: "Connect", icon: "users", body: "Meet the companies and crew you want to work with, and bring them onto the same show.", today: "Get found through your public profile, and search for AV companies and freelance crew." },
  { key: "plan", title: "Plan", icon: "briefcase", body: "Turn a client's idea into an approved plan everyone can trust.", today: "Send a brief, compare quotes and approve changes with a clear record." },
  { key: "resource", title: "Resource", icon: "warehouse", body: "Line up the right crew and gear without chasing spreadsheets.", today: "Request crew by position, build gear lists from your kits and rent gear from other companies." },
  { key: "execute", title: "Execute", icon: "rigging", body: "Keep every team in step from load-in to strike.", today: "Everyone works from the same schedule, call times and day-of sheets." },
  { key: "manage", title: "Manage", icon: "check", body: "Close out the show cleanly and spend less time on paperwork.", today: "Approve hours and keep invoices, checklists and documents with the show." },
  { key: "grow", title: "Grow", icon: "star", body: "Build the skills, reputation and relationships that lead to bigger shows.", today: "Find jobs, take classes, earn skill badges and build your show history." },
];

export const DIFFERENT = {
  title: "Why MyAVSpace is different",
  subtitle: "We started from the problems people in live events deal with every week. Here is how MyAVSpace helps today, and where we are taking it next.",
  challenges: [
    { problem: "Uncertain bookings and unclear rates", answer: "Know where you stand",
      today: "Clear booking offers with position, date and call time, and your rates on your profile.", next: "Rate details on every offer." },
    { problem: "Labor, gear and production working apart", answer: "One show, every team",
      today: "Staffing, gear lists and schedules live on the same show.", next: "Crew and gear plans that stay in sync automatically." },
    { problem: "Too much administrative work", answer: "Less paperwork, more show",
      today: "Requests, offers, hours and invoices follow the show instead of your inbox.", next: "More of the paperwork filled in for you." },
    { problem: "Poor connectivity at the show site", answer: "Ready before doors open",
      today: "Day-of pages and printable sign-in sheets.", next: "Show-site tools that work offline." },
    { problem: "Last-minute changes nobody wrote down", answer: "Every change on the record",
      today: "Change requests with proposals, approvals and history.", next: "Change orders approved by the client on site." },
    { problem: "A professional identity scattered everywhere", answer: "One profile that works for you",
      today: "Your skills, positions, availability and earned badges in one profile.", next: "Credentials that are verified and travel with you." },
    { problem: "Companies that rarely work together", answer: "Built for collaboration",
      today: "Planners, production companies, labor providers and crew on one shared show.", next: "An industry-wide marketplace." },
    { problem: "Invoices and payments that don't connect", answer: "Billing that follows the work",
      today: "Approved hours and invoices kept with the show (no payments run during the pilot).", next: "Connected payments and financial tools." },
  ] as Challenge[],
};

export const FUTURE = {
  title: "The Future We Are Building",
  intro: "Our vision extends beyond today's platform. We're building toward a fully connected live events industry, with new capabilities introduced as development and testing are completed.",
  items: [
    { topic: "Offline show-site operations", title: "Run the show when the Wi-Fi doesn't", body: "Schedules, sheets and check-ins that keep working in the loading dock and catch up when you're back online." },
    { topic: "Portable professional identity", title: "Your career, verified and portable", body: "Credentials, skills and show history that travel with you from company to company." },
    { topic: "Live change orders and client approvals", title: "Say yes to changes on the spot", body: "Price a scope change, get the client's approval and update every team before doors open." },
    { topic: "Intelligent labor and equipment sync", title: "Crew and gear that move together", body: "When the show changes, crew calls and gear lists adjust with it." },
    { topic: "Financial connectivity", title: "Get paid as smoothly as you work", body: "Invoices and payments connected across planners, companies and crew." },
    { topic: "Venue intelligence", title: "Know the venue before load-in", body: "Shared knowledge of docks, power, rigging points and house rules." },
    { topic: "AI-powered production planning", title: "From brief to plan, faster", body: "Help turning a client brief into gear, crew and schedule plans you can refine." },
    { topic: "Education and career development", title: "Grow your skills, grow your career", body: "Learning paths and credentials that open the door to bigger shows." },
    { topic: "Industry-wide marketplace", title: "The whole industry in one place", body: "Crew, gear, services and work, discoverable across the industry." },
    { topic: "Industry intelligence and analytics", title: "Decisions backed by data", body: "Insight into demand, rates and trends to plan and price with confidence." },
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
