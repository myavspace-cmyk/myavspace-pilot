// Code-level switches for features that ship disabled. A feature is off unless the deployment's MAVS_FEATURES
// environment variable lists its key (comma-separated). Turning one on is a configuration change that needs owner
// approval; no database row is involved. Read at call time so tests and deployments can set it.
export type FeatureKey = "show_progress" | "consistency_checks" | "pay_transparency" | "change_approvals" | "room_details";
export function featureOn(key: FeatureKey): boolean {
  return (process.env.MAVS_FEATURES ?? "").split(",").map((s) => s.trim()).includes(key);
}
