# Secure offline show-day access: security design

**Status:** product decisions approved by the owner (#12, comment 7718997804, 2026-12-15). Security review is still required before any build is activated. **No code yet.** When it is built, it ships disabled behind the `offline_showday` switch. Offline use is **not activated** until the CSP is enforced and the security review has passed.

## Problem
Venues often lose signal: basements, ballrooms, loading docks. Crew and coordinators then can't open their call time, room or roster. Today every page is server-rendered and needs a connection. There is no service worker, manifest or offline cache.

## Scope of version 1: read-only, minimal, short-lived
- **What works offline:** the person's own show-day snapshot for today and tomorrow, cached while online.
- **Writes:** none offline. Check-in while offline uses the existing paper sign-in path: the coordinator records times on paper, then enters them with `correct_attendance(p_paper)`, which is already audited.
- **Out of scope for v1:** an offline write queue (check-ins, hours, gear status). **Approved for later development:** offline check-in and check-out, keeping the paper backup. It needs conflict rules and its own security review before any build.

## What a snapshot contains, by role (data minimization)
The snapshot is built server-side by the same RPCs and RLS as the pages. It is JSON, never cached HTML.

| Role | Included | Excluded |
|---|---|---|
| Freelancer / in-house tech | their own calls (show, venue, date, call time, hours, position, call location, room); the show's production contact name | pay, other crew's names and contacts, quotes and invoices, notes |
| Labor coordinator (outside company) | their own company's crew for the day: name, position, call time, room, check-in state at snapshot time; **phone numbers of that crew only** (24-hour limit, below) | pay, other companies' crew and their phones |
| Production office staff | day roster (names, positions, call times, rooms, check-in state), open positions; gear pull list summary with gear access. **Production leads** (labor coordinators, and the lead of a check-in scope) also get phone numbers of the crew assigned to them (24-hour limit, below) | phones for anyone else, crew outside the lead's scope, pay, quotes and invoices, internal notes |
| Planner | none in v1 (no show-day page today) | — |

## Crew phone numbers offline (owner decision, approved)
- **Who:** authorized labor coordinators and production leads only (`is_labor_coordinator`, or `lead_user` of a check-in scope from `checkin_scopes`). Office staff who are neither, crew members and planners never get phones offline.
- **Whose numbers:** only crew assigned to that person (their company's crew, or their check-in scope) for the snapshot's day. They come from the existing `event_crew_contacts` RPC (already permission-checked) and are then filtered to the viewer's scope server-side. Phones are never filtered on the device.
- **Limit:** phone numbers carry their own expiry, at most **24 hours** after download (shorter than the rest of the snapshot). After that they are deleted from the snapshot while the rest stays until its own expiry.
- **Audit:** the snapshot download log records whether phone numbers were included and how many.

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
- **Approved by the owner:** a snapshot expires at the earlier of end of the show day + 12 hours, or 48 hours after download. Phone numbers expire sooner, at most 24 hours after download. Expired data is deleted, not shown.
- The device clock is not trusted alone. The expiry is also checked against the server time recorded at download plus elapsed monotonic time where available. If the two disagree, the earlier expiry wins.

## Known limitations of on-device expiry
- **Expiry is enforced by the app on the device, not by the server.** Once a snapshot is on a phone, the server can't take it back until the phone reconnects. Someone who controls the device can read the data in the browser's developer tools, or with modified code, until the encryption key and records are wiped. That's why:
  - the data is minimized;
  - phone numbers expire after 24 hours and are **permanently deleted** from storage (not just hidden);
  - expired snapshots are deleted, not hidden;
  - deletion runs at every app start, every offline-page open, and every reconnect.
- **The device clock can be wrong or changed.** The app takes the stricter of three times: the device clock since download, elapsed monotonic time while the app is open, and the server time recorded at download. A clock moved backwards counts as expired. Monotonic time doesn't survive a device restart, so after a restart a clock set back can only be caught against the stored download time. That's why there's an absolute 48-hour cap from the server's download time.
- **Revocation needs connectivity.** Removing someone's access takes effect at their next reconnect (status check), or at expiry at the latest.

## Build outline (after approval)
1. `/api/offline/snapshot` and `/api/offline/status` (read-only, RLS, rate limit, audit). Each is behind the `offline_showday` switch.
2. A `/offline` page: a static shell reading the encrypted IndexedDB store. It works with no network.
3. A service worker scoped to `/offline/`, plus `Cache-Control: no-store` on authenticated routes, plus a CSP. The CSP affects the whole app, so it gets its own reviewed PR first.
4. Wipe hooks: sign-out, account switch, 401 response, status-check revocation, expiry.
5. A "Save for offline" control on Show Day and on the freelancer's next call, with an explanation of what is stored and for how long.

## Verification
- **E2E (isolated stack, #49):**
  - each role's snapshot contains exactly the allowed fields (a denylist test for pay, phones and other companies);
  - phone numbers appear only for coordinators and leads, only for their assigned crew, and are gone after 24 hours;
  - revoked access is wiped on reconnect;
  - expired snapshots are not shown;
  - sign-out and account switch wipe.
- **Browser tests:**
  - offline mode shows the snapshot with its banner;
  - the service worker scope is only `/offline/`;
  - no authenticated HTML ends up in Cache Storage.
- **Manual device check:** iOS Safari, Android Chrome, add to home screen.

## Owner decisions (approved 2026-12-15, #12 comment 7718997804)
1. **Crew phone numbers:** authorized coordinators and production leads only, scoped to their assigned crew, 24 hours maximum (section above).
2. **Expiry:** 12 hours after the show day, 48 hours maximum after download.
3. **Attendance:** offline check-in and check-out to be developed later, keeping the paper backup, under a separate security review. Version 1 stays read-only.

These are product approvals only. Activation needs the CSP enforced, this design's security review passed, the build reviewed, and separate owner authorization. No production changes are authorized by these decisions.
