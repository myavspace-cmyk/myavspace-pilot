// Shown the moment someone taps a link, while the next page loads on the server (Next.js streams this first). Before,
// the old page stayed on screen with no sign anything was happening. Visual only.
import "./page-loading.css";

export default function Loading() {
  return (
    <div className="page-loading" role="status" aria-live="polite" data-testid="page-loading">
      <span className="pl-bar" aria-hidden="true" />
      <span className="pl-spin" aria-hidden="true" />
      <span className="pl-text">Loading…</span>
    </div>
  );
}
