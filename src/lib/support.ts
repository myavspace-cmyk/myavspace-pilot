// Support & Moderation labels shared by member and admin pages.
export const KIND: Record<string, string> = { help: "Help request", report: "Report", dispute: "Dispute", appeal: "Appeal", feedback: "Feedback or idea" };
export const KIND_HINT: Record<string, string> = {
  help: "Something isn't working or you need a hand.",
  report: "A person, company or listing breaks the rules or looks like a scam.",
  dispute: "A problem with another member about work, pay or a booking.",
  appeal: "You disagree with a decision MyAVSpace made about your account or listing.",
  feedback: "An idea or suggestion for MyAVSpace.",
};
export const STATUS: Record<string, [string, string]> = {
  open: ["Open", "blue"], in_progress: ["In progress", "blue"], waiting_member: ["Waiting for member", "amber"], resolved: ["Resolved", "green"], closed: ["Closed", ""],
};
export const MEMBER_STATUS: Record<string, [string, string]> = {
  open: ["Received", "blue"], in_progress: ["Being worked on", "blue"], waiting_member: ["Replied: your turn", "amber"], resolved: ["Resolved", "green"], closed: ["Closed", ""],
};
export const PRIORITY: Record<string, string> = { urgent: "red", high: "amber", normal: "", low: "" };
export const TARGET: Record<string, string> = { gig: "gig", job: "job", class: "class", post: "bulletin post", org: "company listing", user: "member" };
export const when = (d: string) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
