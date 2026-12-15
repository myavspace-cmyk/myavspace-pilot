// Code-level switches for features that ship disabled. A feature is off unless the deployment's MAVS_FEATURES
// environment variable lists its key (comma-separated). Turning one on is a configuration change that needs owner
// approval; no database row is involved. Read at call time so tests and deployments can set it.
// Keys are documented in docs/plans/feature-switches.md. This file is identical on every branch and takes any key,
// so adding a feature never edits it (branches merge cleanly in any order).
export type FeatureKey = string;
export function featureOn(key: FeatureKey): boolean {
  const k = key.trim();
  return k !== "" && (process.env.MAVS_FEATURES ?? "").split(",").map((s) => s.trim()).includes(k);
}
