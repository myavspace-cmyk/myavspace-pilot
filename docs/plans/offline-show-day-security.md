# Secure offline show-day access: security design

**Status:** design for security review. **No code.** Nothing is built until this design is approved. When it is built, it ships disabled behind the `offline_showday` switch.

## Problem
Venues often lose signal: basements, ballrooms, loading docks. Crew and coordinators then can't open their call time, room or roster. Today every page is server-rendered and needs a connection. There is no service worker, manifest or offline cache.

## Scope of version 1: read-only, minimal, short-lived
- **What works offline:** the person's own show-day snapshot for today and tomorrow, cached while online.
- **Writes:** none offline. Check-in while offline uses the existing paper sign-in path: the coordinator records times on paper, then enters them with `correct_attendance(p_paper)`, which is already audited.
- **Out of scope for v1:** an offline write queue (check-ins, hours, gear status). It needs conflict rules and a separate review.

## What a snapshot contains, by role (data minimization)
The snapshot is built server-side by the same RPCs and RLS as the pages. It is JSON, never cached HTML.

| Role | Included | Excluded |
|---|---|---|
| Freelancer / in-house tech | their own calls (show, venue, date, call time, hours, position, call location, room); the show's production contact name | pay, other crew's names and contacts, quotes and invoices, notes |
| Labor coordinator (outside company) | their own company's crew for the day: name, position, call time, room, check-in state at snapshot time | phone numbers (see decision 1), pay, other companies' crew |
| Production office staff | day roster (names, positions, call times, rooms, check-in state), open positions; gear pull list summary with gear access | phone numbers (decision 1), pay, quotes and invoices, internal notes |
| Planner | none in v1 (no show-day page today) | — |

## Threats and controls

| Threat | Control | Residual risk |
|---|---|---|
| Lost or stolen device, unlocked | Minimal data (table above); short expiry (below); wipe on sign-out | Data readable until expiry if the device is unlocked. This is stated in the UI and the policy. |
| Shared device or browser profile, or another user signs in | Snapshot is bound to the user id, and every read checks it. On sign-in as anyone else, or on sign-out, all snapshots are wiped first. | — |
| Access revoked (booking cancelled, removed from company) | On every reconnect the device asks `/api/offline/status`, and anything the user may no longer see is wiped. A snapshot never outlives its expiry. | No revocation while the device stays offline. Bounded by the expiry. |
| Stale information (call changed after the snapshot) | Permanent banner: "Offline: as of HH:MM, may be out of date". Snapshots are refreshed whenever online. A pending call change in the snapshot is shown as pending. | Crew may act on an old time. The banner tells them to check with their lead. |
| XSS reading the cache | A content security policy is added with this feature (script-src self plus Next's nonces; no inline eval). The snapshot store is reachable only from the `/offline` page code. | XSS on the origin could still read decrypted data. CSP is the main defense. |
| Disk or forensic access to browser storage | IndexedDB records are encrypted with AES-GCM using a **non-extractable** WebCrypto key generated per user and device, and deleted on wipe. | Protects against copying the storage files to another machine, not against the unlocked device itself. Stated plainly in the policy. |
| Service worker abuse (overly broad cache, stale code) | The worker is scoped to `/offline/` only, and caches only the static assets of the `/offline` shell, by build hash. It never caches authenticated HTML or API responses other than the snapshot. A new build replaces the worker. Every other authenticated route sends `Cache-Control: no-store`. | — |
| Snapshot endpoint abuse (scraping) | `/api/offline/snapshot` is authenticated, uses the same RPCs and RLS, is rate-limited per user, and is limited to today and tomorrow, and only for shows the user is on. Each download is logged with `log_activity(event, 'offline_snapshot')`. | — |
| Session token theft from offline storage | No tokens are stored by the offline feature. Supabase session handling is unchanged. The offline page needs no network auth to display; it never calls the API while offline. | — |

## Expiry
- A snapshot expires at the earlier of: end of the show day + 12 hours, or 48 hours after download. Expired snapshots are deleted, not shown.
- The device clock is not trusted alone. The expiry is also checked against the server time recorded at download plus elapsed monotonic time where available. If the two disagree, the earlier expiry wins.

## Build outline (after approval)
1. `/api/offline/snapshot` and `/api/offline/status` (read-only, RLS, rate limit, audit). Each is behind the `offline_showday` switch.
2. A `/offline` page: a static shell reading the encrypted IndexedDB store. It works with no network.
3. A service worker scoped to `/offline/`, plus `Cache-Control: no-store` on authenticated routes, plus a CSP. The CSP affects the whole app, so it gets its own reviewed PR first.
4. Wipe hooks: sign-out, account switch, 401 response, status-check revocation, expiry.
5. A "Save for offline" control on Show Day and on the freelancer's next call, with an explanation of what is stored and for how long.

## Verification
- **E2E (isolated stack, #49):**
  - each role's snapshot contains exactly the allowed fields (a denylist test for pay, phones and other companies);
  - revoked access is wiped on reconnect;
  - expired snapshots are not shown;
  - sign-out and account switch wipe.
- **Browser tests:**
  - offline mode shows the snapshot with its banner;
  - the service worker scope is only `/offline/`;
  - no authenticated HTML ends up in Cache Storage.
- **Manual device check:** iOS Safari, Android Chrome, add to home screen.

## Decisions for the owner
1. **Phone numbers offline for coordinators:** useful on site, but personal data on devices. Options: exclude them (default); include them for production and labor coordinators only, with 24-hour expiry; or ask each crew member's consent.
2. **Expiry values:** 12 hours after the show day and a 48-hour cap. Confirm or change.
3. **Offline check-in queue (v2):** pursue later with its own review, or keep paper sign-in as the offline path?
