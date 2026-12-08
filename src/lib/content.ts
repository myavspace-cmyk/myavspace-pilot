// Content kinds managed in MAVS Admin > Content Management, and where each one shows up.
export const KINDS: Record<string, [string, string]> = {
  announcement: ["Announcement", "Strip at the top of every member page until hidden"],
  banner: ["Alert banner", "Highlighted strip at the top of every member page"],
  welcome: ["Welcome message", "Card on Home"],
  onboarding: ["Getting started", "Help page, first section"],
  help: ["Help article", "Help page"],
  faq: ["FAQ", "Help page"],
  resource: ["Resource", "Help page"],
  page: ["Public page", "/p/<slug>, open to anyone"],
  legal_terms: ["Terms of Service", "/legal/terms, public; a second admin approves"],
  legal_privacy: ["Privacy Policy", "/legal/privacy, public; a second admin approves"],
  legal_guidelines: ["Community Guidelines", "/legal/guidelines, public; a second admin approves"],
  maintenance: ["Maintenance note", "Extra text on the maintenance page"],
};
export const isLegal = (k: string) => k.startsWith("legal_");
export const STATUS_CHIP: Record<string, [string, string]> = {
  draft: ["Draft", ""], in_review: ["Waiting for review", "amber"], published: ["Published", "green"], archived: ["Archived", ""],
};
