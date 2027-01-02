// Message groups (switch: message_groups; off until MAVS_FEATURES lists it and a Super Admin opens groups).
// The database decides who may do what (20270101130001_message_groups.sql); these are display helpers only.
export const GROUPS_FLAG = "message_groups";
export const INVITE_COOKIE = "mavs_group_invite";
// Set once the invite has been shown, so Home isn't redirected again. A new link clears it.
export const INVITE_SEEN = "mavs_group_invite_seen";
export const isToken = (t: string | undefined | null): t is string => !!t && /^[0-9a-f]{64}$/.test(t);
export const isId = (t: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(t);

// Same list as the check on msg_groups.color; all readable under white text.
export const COLORS: [string, string][] = [["#6d28d9", "Purple"], ["#1d4ed8", "Blue"], ["#0f766e", "Teal"], ["#15803d", "Green"], ["#b45309", "Amber"], ["#b91c1c", "Red"], ["#be185d", "Pink"], ["#334155", "Slate"]];
export const ROLE: Record<Role, string> = { creator: "Creator", admin: "Sub admin", member: "Member" };
export const WHO: [string, string][] = [["everyone", "Everyone"], ["admins", "Only me and sub admins"], ["chosen", "Only members I choose"]];

export type Role = "creator" | "admin" | "member";
export type GroupRow = { id: string; title: string; color: string; photo: string | null; role: Role; status: "active" | "pending"; muted: boolean; paused: boolean; closed: boolean; at: string; unread: number };
export type Person = { id: string; name: string; avatar_path: string | null; avatar_pos: string | null; role: Role; status: "active" | "pending" | "declined" | "removed"; can_post: boolean; can_photo: boolean; reason: string | null };
export type Group = { id: string; title: string; details: string; color: string; photo: string | null; role: Role; join_mode: string; always_approve: boolean; post_mode: string; photo_mode: string;
  paused: boolean; pause_reason: string | null; closed: boolean; photos_allowed: boolean; may_post: boolean; may_photo: boolean; max_message: number; max_members: number; muted: boolean; ai_mod?: boolean; ai_available?: boolean; to_review?: number; backdrop?: string; backdrop_photo?: string | null;
  invite: { token: string; on: boolean } | null; reasons: string[] | null; people: Person[] };
export type Msg = { id: number; author: string | null; name: string; at: string; deleted: boolean; mine: boolean; body: string; photo: string | null; state?: "posted" | "checking" | "held" | "rejected" | "blocked"; care?: boolean;
  avatar_path?: string | null; avatar_pos?: string | null; reply?: { id: number; gone: boolean; name: string | null; body: string | null; photo: boolean } | null; reactions?: { emoji: string; n: number; mine: boolean }[] };
// One row on screen: day is set on the first message of a day, first on the first of a run by the same person.
export type ChatMsg = Msg & { url?: string; time: string; day?: string; first: boolean };
export type Waiting = { id: number; name: string; mine: boolean; at: string; body: string; photo: string | null; unchecked: boolean; why: string[] };
export type Rules = { open: boolean; max_groups: number; max_members: number; max_subadmins: number; max_message: number; per_minute: number; photos: boolean; always_approve: boolean; reasons: string[];
  fee_pct: number; processing_paid_by: string; ad_share_pct: number | null; ai_mod?: boolean; ai_mod_plus?: boolean };

// Why the AI check held a message, in words for group admins.
export const WHY: Record<string, string> = { harassment: "Possible harassment", hate: "Possible hate", sexual: "Sexual content", violence: "Violence", self_harm: "Possible self-harm", illegal: "Possibly illegal", spam: "Possible spam", scam: "Possible scam", off_topic: "Off topic" };
export const AI_NOTE = "An AI service checks messages and photos in this group before they post.";

// The Super Admin form as the values the database expects. Blank ad share means "not decided".
export function rulesFromForm(f: FormData): Record<string, unknown> {
  const n = (k: string) => { const v = String(f.get(k) ?? "").trim(); return v === "" ? null : Number(v); };
  const on = (k: string) => f.get(k) === "1";
  // Only sent when the page showed them, so the form still saves before the moderator's database update.
  const ai = f.has("ai_shown") ? { ai_mod: on("ai_mod"), ai_mod_plus: on("ai_mod_plus") } : {};
  return { open: on("open"), photos: on("photos"), max_groups: n("max_groups"), max_members: n("max_members"), max_subadmins: n("max_subadmins"),
    max_message: n("max_message"), per_minute: n("per_minute"), fee_pct: n("fee_pct"), ad_share_pct: n("ad_share_pct"), processing_paid_by: String(f.get("processing_paid_by") ?? "creator"),
    reasons: String(f.get("reasons") ?? "").split("\n").map((x) => x.trim()).filter(Boolean), ...ai };
}

// Same lists as the checks on msg_group_reactions.emoji and msg_groups.backdrop.
// The pictures are public/assistants/mic/<name>.webp. The first six are the quick row.
export const MIC: [string, string][] = [["thumbs", "Thumbs up"], ["love", "Love it"], ["laugh", "Laughing"], ["yay", "Yay"], ["done", "Done"], ["cool", "Cool"], ["heart", "Heart"], ["party", "Party"], ["star", "Star"], ["excited", "Excited"], ["wave", "Wave"], ["wink", "Wink"], ["giggle", "Giggle"], ["sing", "Singing"], ["listen", "Listening"], ["idea", "Idea"], ["question", "Question"], ["hmm", "Hmm"], ["search", "Looking"], ["checklist", "Checklist"], ["calendar", "Calendar"], ["laptop", "On the laptop"], ["phone", "On the phone"], ["gear", "Working on it"], ["running", "On my way"], ["warning", "Warning"], ["shh", "Quiet"], ["sleep", "Sleepy"], ["sad", "Sad"], ["angry", "Angry"]];
export const micSrc = (k: string) => `/assistants/mic/${k}.webp`;
export const micName = (k: string) => MIC.find((m) => m[0] === k)?.[1] ?? "Reaction";
export const BACKDROPS: [string, string][] = [["plain", "Plain"], ["group", "Group color"], ["sky", "Sky"], ["mint", "Mint"], ["sand", "Sand"], ["rose", "Rose"], ["night", "Night"]];

// Your own messages; any message for the creator; any but the creator's for a sub admin. The database checks again.
export const canDelete = (g: Group, m: Msg, creator?: string) => m.mine || g.role === "creator" || (g.role === "admin" && m.author !== creator);

const ET = { timeZone: "America/New_York" } as const;
export function chatRows(list: Msg[], urls: Map<string, string>, now = new Date()): ChatMsg[] {
  const day = (d: Date) => d.toLocaleDateString("en-US", { ...ET, year: "numeric", month: "long", day: "numeric" });
  const today = day(now); const yesterday = day(new Date(now.getTime() - 86400000));
  return list.map((m, i) => {
    const at = new Date(m.at); const p = list[i - 1]; const d = day(at); const newDay = !p || day(new Date(p.at)) !== d;
    return { ...m, url: m.photo ? urls.get(m.photo) : undefined, time: at.toLocaleTimeString("en-US", { ...ET, hour: "numeric", minute: "2-digit" }), day: newDay ? (d === today ? "Today" : d === yesterday ? "Yesterday" : d) : undefined,
      first: newDay || p.author !== m.author || at.getTime() - new Date(p.at).getTime() > 300000 };
  });
}
