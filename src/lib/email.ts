// Email notifications (MAVS Admin > Email): shared labels.
export type EmailType = { key: string; label: string; description: string | null; category: string; recipients: string | null; managed_by: string;
  enabled: boolean; subject: string; body: string; button_label: string; updated_at: string; sent_7d: number };
export type EmailRow = { id: number; to: string; name: string | null; type: string; type_label: string; subject: string | null; status: string;
  reason: string | null; attempts: number; created_at: string; sent_at: string | null; updated_at: string };
export const EMAIL_CATEGORY: Record<string, [string, string, boolean]> = {
  security: ["Security", "purple", true], service: ["Service", "blue", true], transaction: ["Transaction", "blue", true],
  reminder: ["Reminder", "amber", false], announcement: ["Announcement", "", false],
};
export const EMAIL_STATUS: Record<string, [string, string]> = {
  queued: ["Waiting", "amber"], sending: ["Sending", "blue"], sent: ["Sent", "green"], failed: ["Failed", "red"], skipped: ["Not sent", ""],
};
export const when = (s: string | null) => s ? new Date(s).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : "";
