# Competitor analysis and planner needs (Issue #13)

- **Author:** Perplexity, Research & Competitive Intelligence Agent
- **Research date:** 2026-12-10 (America/New_York). Revision 2 adds sources checked the same evening, after ChatGPT's review.
- **Issue:** [#13](https://github.com/myavspace-cmyk/myavspace-pilot/issues/13)
- **Status:** Revision 2, for ChatGPT review. **Nothing here is an approved work order.** Every opportunity is a research lead until ChatGPT and the owner say otherwise.

**How to read this report.** Each claim is labeled:
- **[Fact]** comes from the vendor's own public page or a primary source (government, standards body, official docs).
- **[Third-party]** comes from a survey, trade press or a review site.
- **[Estimate]** is my calculation or inference. The working is shown.
- **[Recommendation]** or **[Hypothesis]** is my opinion, for ChatGPT and the owner to decide on.

Competitor statements cover **only the products reviewed, based on their public pages**. When I say a feature is missing, that means I didn't see it on those pages. It doesn't mean the product lacks it.

**Prices** are list prices on the research date, excluding tax. The currency and billing period are given where the vendor states them. "Quote-based" means no public price.

---

## 1. Summary

1. **None of the products reviewed covers MyAVSpace's whole multi-company workflow.** That workflow runs from the planner approving a quote, to the production company, to the labor company, to the freelancer, with each party seeing only its own data. Most products reviewed fall into two groups. Some are ops tools used inside one company (LASSO, Rentman, Flex, Current RMS, HireHop, Workstaff, Teambridge, Filmo, Stagera). Others are marketplaces where buyers book individual workers (BookACrew, LASSO Crew Marketplace, FreelanceAudioVisual.com, Instawork). **[Estimate]**
2. **Booked AV is the exception.** Besides booking individual technicians, it runs an "Open Bid Market" where verified labor companies bid on a crew request. Booked AV labels it experimental, and broker coverage varies by area ([Booked AV](https://bookedav.com/)). **[Fact]** LASSO's marketplace makes LASSO the employer: its page says marketplace crew are LASSO W-2 employees ([LASSO Talent](https://www.lasso.io/talent)). **[Fact]** Tools built to serve labor companies look like an underserved niche among the products reviewed. **[Estimate]**
3. **Planners are under budget pressure, and AV is one of the named cost drivers.** 79% of corporate planners report expenses up at least 5% year over year (n=111) ([Skift Meetings, Sep 9 2026](https://meetings.skift.com/reports/corporate-meetings-in-2026/)). 61.9% of event professionals name budget as their top challenge ([EventsAir](https://www.eventsair.com/resources/state-of-events-report)). **[Third-party]**
4. **MyAVSpace already has a large share of what competitors sell.** The matrix in section 2 shows what exists, what's partial and what's new. It's there so engineering work isn't assigned twice.
5. **MyAVSpace already has a pricing plan catalog.** Section 5 records it as the current proposed baseline. Anything I suggest beyond it is marked as a new hypothesis.
6. **Legal and tax facts changed recently:**
   - The Labor Department finalized a new federal contractor rule on Nov 19, 2026, effective Jan 22, 2027.
   - The 1099-NEC/MISC threshold is $2,000 for tax years beginning after 2025.
   - New FCC rules on opting out of texts took effect Nov 25, 2026.

   All three need a lawyer's review (section 7).

---

## 2. What MyAVSpace already has

This is from a read-only search of `main` at commit `a895e32` on 2026-12-10. **Unknown** means I couldn't confirm it from the code. Unmerged branches, such as [PR #14](https://github.com/myavspace-cmyk/myavspace-pilot/pull/14), weren't fully reviewed.

| Capability seen at competitors | Status | Where it lives |
|---|---|---|
| Sending positions to an outside labor company, with accept, decline and hand-back | **Exists** | `supabase/migrations/20261204080000_phase1c_outside_labor.sql`; PRs #4, #6 |
| Several labor companies bidding on one request, compared side by side (Booked AV style) | **New** (not found) | none |
| Open jobs and gigs for freelancers | **Exists** | `src/app/jobs/page.tsx`; HANDOFF.md ("gigs with Find freelancers") |
| Open positions shown on the crew schedule | **Planned**, no branch or PR found | Riverside Tech Expo work (owner context) |
| Planner quote approval, revisions and invoices | **Exists** | `src/app/events/[id]/money/page.tsx` (`event_money` RPC) |
| Planner view of live staffing cost against the quote | **Partial, unknown** | Labor invoices are hidden from planners by design (HANDOFF.md, Phase 4) |
| Worked-hours review (approve, or ask for a correction) | **Exists** | `supabase/migrations/20261201013149_pilot_call_changes_hours.sql` (`review_hours`) |
| Bills to production based on approved hours | **Exists** | `supabase/migrations/20261206130000_phase4c_labor_invoices.sql` |
| Hours signed off by every party (planner, production, labor) | **Unknown** | none |
| Blocking offers to crew whose certification has expired | **Exists** for the 19 safety-sensitive positions | `20261202054000_av_staffing_positions.sql`, `20261204070000_phase1b_coordinator_checks.sql` |
| Certification expiry reminders | **Exists** (expired, or due within 30 days) | `20261210120000_pro_profile.sql` |
| Skills verification and badges | **Exists** | Skills quiz, gear quiz, paid evaluations (HANDOFF.md) |
| Gear rentals between companies | **Exists**, request and quote only; companies don't see each other's stock (owner decision, Dec 6) | `20261206060000_phase3_rental_requests.sql` |
| Calendar feed (.ics) or external calendar sync | **New**. The in-app `/calendar` exists. No `text/calendar`, `VCALENDAR` or `webcal` found in `src` or `supabase`. | The Freelancer Pro plan already lists "Calendar sync" as a feature (`20261207220000_platform_accounts_memberships.sql`). Worth checking whether the app currently advertises a feature that isn't built. |
| Accounting export (QuickBooks, Xero) | **Partial**. Admins have CSV exports. No accounting export for members found. | `src/app/admin/reports/export/route.ts` |
| Email | **Built, not connected** (Resend) | `docs/email-setup.md` |
| Payments and payouts (Stripe Connect) | **Not started**. Billing is off. | `/admin/integrations` |
| Text messages (Twilio) | **Not started** | HANDOFF open item 6 |
| Monday.com, Outlook, Drive/Dropbox/Box pickers, AI shift-filling | **New** | none |

---

## 3. Competitor comparison

### 3.1 The four named in the issue

| | BookACrew | LASSO | Rentman | Cvent |
|---|---|---|---|---|
| What it is | Marketplace for booking individual AV crew, New York City only ([BookACrew](https://bookacrew.app/)) | Modular ops platform for production companies: crew, inventory, finance, events, AI ([LASSO pricing](https://www.lasso.io/pricing)) | Ops platform for rental and production companies ([Rentman pricing](https://rentman.io/pricing)) | Enterprise platform for planners: registration, attendee app, check-in, venue sourcing ([Cvent pricing](https://www.cvent.com/en/event-management-software/cvent-pricing)) |
| Pricing (currency, billing period) | Free for clients to post. Client Premium USD $19.99/mo or $199/yr. Crew Pro USD $9.99/mo or $99/yr ([Terms](https://bookacrew.app/terms)) | Quote-based, priced by module ([LASSO pricing](https://www.lasso.io/pricing)) | EUR (USD toggle available). Monthly prices; paying yearly saves 8%. €39/mo platform fee, plus Crew at €14, €19 or €24 per power user per month. Basic crew accounts are free ([Rentman](https://rentman.io/pricing), [Crew pricing](https://rentman.io/pricing/crew)) | Quote-based ([Cvent](https://www.cvent.com/en/event-management-software/cvent-pricing)). A third-party estimate puts the annual license at USD $20K–$79K+ ([Docket](https://www.docket.io/resources/research/cvent-pricing)) **[Third-party]** |
| Take rate | Keeps 20% of each booking (Standard crew) or 15% (Elite crew), taken from the crew's side ([Terms](https://bookacrew.app/terms)) | Marketplace labor is billed by the minute, with fees included in the invoice. No percentage stated ([LASSO Talent](https://www.lasso.io/talent)) | None stated | None stated |
| Key features | Clients post gigs and crew apply. Full-day card hold. GPS check-in within 500 ft. Billing on exact hours. 72-hour dispute window ([Terms](https://bookacrew.app/terms)) | Scheduling, time tracking, multi-state payroll, travel, crew marketplace, Shoflo Rundown, AI agent ([Crew](https://www.lasso.io/crew-management), [Pricing](https://www.lasso.io/pricing)) | Crew planner filtered by skill and availability, crew app, bulk and first-come offers, planned vs. actual hours ([Rentman crew](https://rentman.io/products/crew-scheduling-software)) | Registration, Attendee Hub, OnArrival check-in, venue sourcing, diagramming ([Cvent](https://www.cvent.com/en/event-management-software/cvent-pricing)) |
| Integrations | Stripe and Stripe Connect ([For clients](https://bookacrew.app/for-clients)) | CRM integration and an API, few specifics given ([LASSO](https://www.lasso.io/)) | QuickBooks Online, Xero, Exact Online, Zapier, API ([Rentman crew](https://rentman.io/products/crew-scheduling-software), [Communication](https://rentman.io/solutions/event-crew-communication-software)) | Salesforce, Marketo, HubSpot, Concur, Zoom, Teams, Webex, REST API with webhooks ([Integrations](https://www.cvent.com/en/event-management-software/cvent-integrations), [Developer Hub](https://developers.cvent.com/docs)) |
| Possible opening for MyAVSpace **[Estimate]** | Public pages show only NYC and individual gigs. No show plan, gear or labor-company layer seen | Sold through sales calls. Its marketplace employs crew directly | Charges per power user. Its freelancer marketplace is listed under the invite-only Enterprise tier | Public pages show no AV crew or gear tools. AV vendors are used by planners, not run in Cvent. **Cvent Reposite (supplier marketplace) was not assessed**: its page didn't load. |

### 3.2 Other relevant competitors

| Product | Type | Pricing (currency, period) | Worth noting |
|---|---|---|---|
| **Flex Rental Solutions** | AV rental and inventory | Home page says "from $510 per month" with unlimited users. The pricing page gives no amounts, contract term or currency ([Flex](https://www.flexrentalsolutions.com/), [Flex pricing](https://www.flexrentalsolutions.com/pricing/)) | Says it isn't a fit for teams of 1–2, budgets under $300/mo, or first-year businesses |
| **Current RMS** | Rental system (Kerridge) | Monthly. USD $84.50 for the first user, $52.50 per extra user. Also priced in GBP, EUR, AUD, ZAR ([Current RMS](https://www.current-rms.com/pricing)) | No setup fee. Support included. |
| **HireHop** | Rental system | Billed in GBP: £46/mo for the first user, £23 per extra user (about $64 and $32). Free Starter tier ([HireHop](https://hirehop.com/pricing/)) | API only on Enterprise |
| **Goodshuffle Pro** | Event rental (party and decor) | USD. Lite $39/mo. Standard $99/mo billed yearly or $139 monthly. QuickBooks add-on $39 (annual) or $49 (monthly) per month ([Goodshuffle](https://pro.goodshuffle.com/pricing)) | Subrentals inside one company's records. Google Calendar and Maps. |
| **Workstaff** | Event staffing app | Free for up to 5 workers. Pro "from $99" and Max "from $139" per manager per month. Currency not stated beyond "$" ([Workstaff](https://workstaff.app/pricing)) | Per-manager seats plus tiers by number of active workers |
| **Teambridge** | Live-event workforce management | Quote-based ([Teambridge](https://www.teambridge.com/industry/live-events/event-production)) | AI agents fill open positions and handle timecards. Helios AI admin is in beta. |
| **Filmo** | Crew, gear and transport (EU) | From €39 per user per month, billed yearly, excluding VAT ([Filmo](https://www.filmo.io/industries/event-staffing)) | Blocks callouts when a certification has lapsed. Xero, QuickBooks, Sage, Stripe, Slack. |
| **Stagera** | Crew management | Not stated. 15-day free trial ([Stagera](https://stagera.ai/crew-management-software/)) | Certification expiry alerts |
| **Booked AV** | Technician marketplace, plus bids from labor companies | USD $25 per job post (up to 10 positions). Labor companies bid for $0 ([Booked AV](https://bookedav.com/)) | **Closest to MyAVSpace's model.** Has a Crew Manager tool and an experimental bid market for labor companies. |
| **FreelanceAudioVisual.com** | National AV directory plus show tools | Free for technicians. Companies pay $9.99 per seat per month or $99 per seat per year during beta, rising to $14.99. No commission ([FAV for companies](https://freelanceaudiovisual.com/for-companies)) | Beta, launched April 2026. Google Calendar and Gmail connections ([FAV](https://freelanceaudiovisual.com/)) |
| **Instawork** | General hourly staffing | One all-inclusive hourly rate per shift. No subscription ([Instawork](https://www.instawork.com/pricing)) | Covers events but isn't AV-specific. Who employs its workers was **not verified** (its FAQ didn't load). |

**Market patterns [Estimate]:**
- Several products reviewed are new or in beta: FreelanceAudioVisual.com, Booked AV's bid market, Teambridge Helios.
- Among AV-specific marketplaces, the coverage stated publicly is limited. BookACrew covers NYC. LASSO says its marketplace covers the top 25 US event markets ([LASSO Talent](https://www.lasso.io/talent)).
- AI shift-filling agents appear at LASSO and Teambridge.

---

## 4. Planner and production pain points

| Pain point | Evidence | What MyAVSpace already has, and what's still a lead |
|---|---|---|
| Budget pressure and rising AV costs | 79% of corporate planners report expenses up at least 5%. 47% have flat budgets and 19% have cuts. AV is named as a cost driver (n=111) ([Skift](https://meetings.skift.com/reports/corporate-meetings-in-2026/)). 9 in 10 say inflation affects their events, including AV spending ([Convene/PCMA, Nov 2026](https://www.pcma.org/convene-meetings-market-survey-2026/)). **[Third-party]** | **Already has:** quotes, revisions and invoices. **Lead:** show planners the change orders and cost-to-date that production bills them. Never show labor pay or labor invoices. |
| Planners rely on outside vendors, including AV | 95% use on-site support vendors. 52% often or always use AV and production vendors (n=1,650+, July 2025) ([Cvent 2026 Planner Sourcing Report](https://eu-assets.contentstack.com/v3/assets/blt725d5e066dc2264b/bltf2f4b1a31e6f0505/6a7cab00d16fc34f6d35717b/2026_Cvent_Global_Planner_Sourcing_Report.pdf)). **[Third-party]** | **Already has:** a planner account type, with a free Basic plan for 1 event. |
| Inexperienced staff and shortages | 42% of planners feel venue staffing shortages mainly as inexperienced staff ([Cvent report](https://eu-assets.contentstack.com/v3/assets/blt725d5e066dc2264b/bltf2f4b1a31e6f0505/6a7cab00d16fc34f6d35717b/2026_Cvent_Global_Planner_Sourcing_Report.pdf)). A trade blog calls the crew shortage "structural" ([GearSource](https://gearsource.com/blog/crew-shortage-live-events-honest-2026)). Integrators say they hire from "the same small pool" ([AVNetwork, Dec 3 2026](https://www.avnetwork.com/news/top-integrators-2026-workforce-challenges)). **[Third-party, opinion-heavy]** | **Already has:** quizzes, evaluations and certification gates. **Lead:** show reliability and on-time history. |
| Software gets in the way | 20% of planners say technology hinders venue sourcing ([Cvent report](https://eu-assets.contentstack.com/v3/assets/blt725d5e066dc2264b/bltf2f4b1a31e6f0505/6a7cab00d16fc34f6d35717b/2026_Cvent_Global_Planner_Sourcing_Report.pdf)). A vendor survey reports frustration with disconnected tools, and 71% of respondents don't pay for planning software (n=750, 2025) ([EventPlanner.ai](https://eventplanner.ai/survey)). **[Third-party; the second source is a vendor with a commercial interest]** | **Lead:** things planners can use outside the app, such as calendar feeds and PDFs |
| Disputes over hours and no-shows | BookACrew bills on GPS-verified hours with a 72-hour dispute window ([Terms](https://bookacrew.app/terms)). LASSO automates reconciliation after the event ([Talent](https://www.lasso.io/talent)). **[Fact]** | **Already has:** check-in, hours review, bills based on approved hours. **Unknown:** whether every party signs off. |

**Gap in the evidence:** I found no primary data on AV labor rates or no-show rates in Florida or nationally.

---

## 5. Pricing

### 5.1 MyAVSpace's current proposed baseline (not changed by this report)

This is the plan catalog seeded in `supabase/migrations/20261207220000_platform_accounts_memberships.sql`, as summarized by ChatGPT. **Billing is off. Nothing here is approved for charging.**

| Account type | Plans in the catalog |
|---|---|
| Freelancer | Basic: free. Pro: $9.99/mo or $99.90/yr. |
| Production company | Flat monthly: $300/mo or $3,000/yr, 25 seats, then $10 per extra seat. Or pay as you go: 3% of completed payments, 10 seats, then $15 per extra seat. ChatGPT notes a usage-based alternative is under consideration. |
| Labor provider | Flat monthly: $150/mo or $1,500/yr, 25 seats, then $10 per extra seat. Or the same 3% pay-as-you-go plan. |
| Event planner | Basic: free, 1 active event. Pro: $29.95/mo or $299.50/yr, with a 90-day free trial. |

### 5.2 How the baseline compares [Estimate]

- **Labor provider, $150/mo.** That's below Workstaff Pro for a single manager ($99) plus a second manager. It's also below LASSO and Flex, which quote or start at $510.
- **Production company, $300/mo.** That's under Flex's $510 floor and above a small Rentman setup. For example, €39 + 3 × €19 = €96/mo for 3 Crew Standard power users, before add-ons.
- **The 3% plan.** It costs less up front than BookACrew's 20% or 15% commission. Note the difference in who pays: BookACrew takes its commission from crew pay, while MyAVSpace's 3% applies to completed payments.

### 5.3 New hypotheses (not approved, for owner decision)

- **H1:** Raise or remove seat limits for small labor companies. The idea is to avoid shared logins, which per-seat pricing tends to cause.
- **H2:** Make the planner Basic plan more generous, for example more than 1 active event. Production companies would then bring their planners onto the platform.
- **H3:** Put any future transaction fee on the buyer, not on crew pay.
- **Validate first:** interview the pilot companies about willingness to pay before changing anything.

### 5.4 Stripe fees: models and worked example

These are Stripe's published fees ([Stripe Connect pricing](https://stripe.com/connect/pricing), [Stripe pricing](https://stripe.com/pricing)). **[Fact]**

| Fee | Stripe-handled pricing | Platform-handled pricing |
|---|---|---|
| Card processing (US domestic) | 2.9% + $0.30, paid by the connected account to Stripe | 2.9% + $0.30, **paid by the platform**, which can recover it through its own fees |
| Monthly active account (any account receiving a payout that month) | $0 | $2 per account |
| Standard payout | $0 | 0.25% + $0.25 per payout |
| Instant payout | 1% | 1% |
| 1099 tax forms | $0. Stripe issues the 1099-K. | $2.99 per IRS filing, $1.49 per state filing, $2.99 per mailed copy |

**Worked example [Estimate].** These are the assumptions behind the $34.05 in revision 1:
- Platform-handled pricing, so MyAVSpace pays.
- One $1,000 US domestic card payment.
- One standard (not instant) payout of $1,000 to one connected account.
- That account receives no other payouts that month.
- No tax-form fees included.

| Fee | Calculation | Amount |
|---|---|---|
| Card processing | \(0.029 \times 1000 + 0.30\) | $29.30 |
| Standard payout | \(0.0025 \times 1000 + 0.25\) | $2.75 |
| Monthly active account | flat | $2.00 |
| **Total** | | **$34.05 (3.4%)** |

Under Stripe-handled pricing, the connected account pays the $29.30 and MyAVSpace pays no Connect fees. The account fee is per account per month, not per payout, so its share per payment drops as volume grows.

The owner's money-flow decision (Dec 6) has four separate payment legs: planner to production, production to labor, labor to freelancer, and renter to rental company. Each leg that runs on card would incur its own processing fee. ACH wasn't priced.

---

## 6. Integrations

| Priority **[Rec.]** | Integration | Facts | Requirements and risks |
|---|---|---|---|
| P1 | **Calendar feed (.ics)**, opt-in | iCalendar (RFC 5545) is an open exchange format ([RFC 5545](https://datatracker.ietf.org/doc/html/rfc5545)). Google warns that a calendar's secret iCal address should be known only to its owner, and resetting it invalidates the old one ([Google Calendar Help](https://support.google.com/calendar/answer/37648)). | **Treat the feed URL like a password:** anyone with the link can read it. Make it opt-in. Use a long random token (≥128 bits) stored only as a hash. Allow revoke and reissue. Include only the minimum: show name, call time, venue name and city. No pay, contacts, notes or files. Re-check access on every request, so crew removed from a show drop out of the feed. Send `noindex`, add rate limits, log each access. **No Google OAuth or app review is needed for a simple feed.** Two-way sync (below) is different. |
| P1, owner approval needed | **Stripe Connect** | See section 5.4 | Billing is off until the owner approves. Keep existing pay-privacy rules and access policies. |
| P2 | **Accounting export** (CSV first, then QuickBooks or Xero) | Rentman, Flex, Filmo and Goodshuffle offer one. Goodshuffle charges $39–49/mo for its QuickBooks add-on ([Goodshuffle](https://pro.goodshuffle.com/pricing)) | Only export what that company can already see. Log every export. |
| P2 | **Two-way Google Calendar sync** | Narrow scopes exist, such as `calendar.app.created` ([Google scopes](https://developers.google.com/workspace/calendar/api/auth)). Public apps using sensitive or restricted scopes need verification, and restricted scopes need an annual security assessment ([Google Cloud Help](https://support.google.com/cloud/answer/13464321)). | **Not confirmed:** whether `calendar.app.created` counts as sensitive. Google's Limited Use policy applies. |
| P2 | **File storage pickers** | Dropbox Chooser needs no production approval, and its direct links expire after 4 hours ([Dropbox](https://www.dropbox.com/developers/chooser)). OneDrive's picker uses delegated access only, to files the user can already open ([Microsoft](https://learn.microsoft.com/en-us/onedrive/developer/controls/file-pickers/)). [Box](https://developer.box.com/guides/embed/ui-elements/picker/), [Google Picker](https://developers.google.com/workspace/drive/api/guides/picker). | **MyAVSpace's access rules don't control who can open a file on Dropbox, Box or Drive.** A public sharing link stays readable by anyone, even after someone is removed from the show. Store file IDs, not expiring links. Warn users when a link is public, and prefer restricted links. Keep files that need protecting in MyAVSpace's private storage. |
| Hold | **Resend Pro** ($20/mo, 50,000 emails) | Free plan: 3,000 emails a month, 100 a day ([Resend](https://resend.com/pricing)) | **Hold until real email volume is measured** (ChatGPT's decision). Trigger to revisit: daily sends nearing 100 on show days. |
| P3 | **Microsoft 365 / Outlook calendar** | Graph supports events, change notifications and free/busy ([Microsoft Graph](https://learn.microsoft.com/en-us/graph/outlook-calendar-concept-overview)) | The .ics feed covers Outlook in the meantime |
| P3 | **Monday.com** | **API calls per day** (developer docs): Free 200, Basic/Standard 1,000, Pro 10,000, Enterprise 25,000 ([rate limits](https://developer.monday.com/api-reference/docs/rate-limits)). **Integration and automation actions per month** are a separate allowance: Standard 250, Pro 25,000, Enterprise up to 250,000 ([monday pricing](https://monday.com/pricing)). Plans are Basic $9, Standard $12, Pro $19 per seat per month, billed annually, excluding tax, and vary by country. | A one-way status push could use either API calls or integration actions, depending on how it's built. Batch updates. Build only if pilot users ask. |
| P3 | **Text messages (Twilio)** | US price per message segment $0.0083, plus carrier fees of $0.0035–$0.005. A2P 10DLC registration fees apply, amount not stated ([Twilio](https://www.twilio.com/en-us/sms/pricing/us)) | Consent rules in section 7 |

---

## 7. Security, privacy and regulatory risks

**This is research, not legal advice. Everything marked "Counsel" needs a lawyer's review.**

| Risk | Facts as of 2026-12-10 | Notes |
|---|---|---|
| **Worker classification (Counsel)** | The Labor Department announced a final rule on Nov 19, 2026, **effective Jan 22, 2027**. It rescinds the 2024 rule and uses an "economic reality" test. The two core factors are (1) the nature and degree of control over the work and (2) the worker's opportunity for profit or loss ([DOL release](https://www.dol.gov/index.php/newsroom/releases/whd/whd20261119), [DOL FAQ](https://www.dol.gov/agencies/whd/flsa/misclassification/2026rulemaking/faqs)). The rule covers the FLSA, FMLA and MSPA. **It does not change IRS tax classification, and it doesn't displace stricter state tests** such as the ABC test in California and New Jersey ([DOL FAQ](https://www.dol.gov/agencies/whd/flsa/misclassification/2026rulemaking/faqs), [CA Labor](https://www.labor.ca.gov/employmentstatus/abctest/)). | Revision 1 overstated this. **Which party controls pay doesn't by itself make contractor status lawful.** Classification depends on the whole relationship. App features that set schedules, require exclusivity or limit work for others could bear on control. **A single all-inclusive price doesn't by itself mean the platform is the employer.** LASSO's page says its marketplace crew are W-2 employees. Instawork's status wasn't verified. |
| **Tax reporting (Counsel / CPA)** | For tax years beginning after 2025, the 1099-NEC/MISC threshold is **$2,000**, and it may be adjusted for inflation starting in 2027. **Card and third-party-network payments go on Form 1099-K, filed by the payment settlement entity, not on 1099-NEC/MISC** ([IRS instructions, rev. 12/2026](https://www.irs.gov/instructions/i1099mec)). A third-party settlement organization files 1099-K only when payments to a payee exceed **$20,000 and more than 200 transactions** ([IRS FAQ, Oct 23 2025](https://www.irs.gov/newsroom/irs-issues-faqs-on-form-1099-k-threshold-under-the-one-big-beautiful-bill-dollar-limit-reverts-to-20000)). Stripe issues the 1099-K when Stripe controls pricing or the connected account pays Stripe directly. When the platform controls pricing, the platform is responsible for the relevant 1099 forms ([Stripe docs](https://docs.stripe.com/connect/tax-reporting)). | It depends on how the money moves. **If paid outside the app** (ACH, check), each payer, such as a labor company paying a freelancer, files its own 1099-NEC once the $2,000 threshold is met. **If paid by card or through Stripe Connect,** the 1099-K rules apply, and who files depends on the Stripe pricing model. In-house team pay stays in the company's own payroll (owner decision). |
| **Text messages (Counsel)** | **Federal (TCPA):** texts sent with an autodialer need prior consent. Marketing texts need written consent. People can opt out "in any reasonable manner" ([FCC](https://www.fcc.gov/consumers/guides/stop-unwanted-robocalls-and-texts)). An FCC rule **effective Nov 25, 2026** requires honoring opt-outs within 10 business days. Opting out of a marketing message stops all future marketing from that sender. Opting out of an informational message can apply only to that category of message ([Federal Register 2026-21821](https://www.federalregister.gov/documents/full_text/html/2026/10/26/2026-21821.html)). **Florida (FTSA, s. 501.059):** covers sales texts ("telephonic sales calls"). Sending them with automated systems needs **prior express written consent**. Damages are $500 per violation, or up to 3× if willful. Before suing over text messages, the recipient must reply STOP, and the sender then has 15 days to stop ([Fla. Stat. 501.059](https://www.flsenate.gov/Laws/Statutes/2024/501.059)). | **Keep transactional texts** (shift offers, call times) **separate from marketing texts.** A marketing line in a shift text can change which rules apply. Collect consent separately for each type, and log it. Honor STOP and other reasonable opt-outs within the federal deadline. Other states have their own rules, not reviewed here. |
| **Location data** | BookACrew runs a geofence for the whole shift and auto-checks crew out after 2 hours outside it ([For clients](https://bookacrew.app/for-clients)). | **[Rec.]** Record location only at check-in and check-out, if at all. Disclose it, keep it briefly, and show it to the fewest people possible. |
| **State privacy laws (Counsel)** | Florida's Digital Bill of Rights applies only to companies with over $1B in revenue that also meet other criteria ([Fla. Stat. 501.702](https://www.flsenate.gov/Laws/Statutes/2024/501.702)). California's CCPA regulations took effect Jan 1, 2026, and the newer package covers automated decision-making ([CPPA](https://cppa.ca.gov/regulations/)). Whether CCPA applies to MyAVSpace wasn't assessed. | Legal pages aren't published yet (HANDOFF open item 7) |
| **Background checks** | Employers using background reports need a stand-alone notice, written permission, and adverse-action steps ([FTC](https://www.ftc.gov/business-guidance/resources/using-consumer-reports-what-employers-need-know)). The FTC page is about applicants and employees, not contractors. | If checks are added, use an FCRA-compliant provider and don't store the reports in MyAVSpace |
| **Google data access** | Google user data may only be used for features users can see. Restricted scopes need an annual assessment ([Google Cloud Help](https://support.google.com/cloud/answer/13464321)). | Use the narrowest scopes |
| **Competitor data** | BookACrew's terms prohibit collecting or exporting its data to build a competing service ([Terms](https://bookacrew.app/terms)). | Never import competitor data |

---

## 8. Research leads, ranked [Recommendation]

These are **not work orders**. ChatGPT's assessment from its review is included.

| # | Lead | Status (section 2) | ChatGPT's assessment | Note |
|---|---|---|---|---|
| 1 | Let production compare responses from several labor companies on one request | Routing exists. Multi-company bidding is new. | High. Check what's already built first. | Build on phase 1c. Don't rebuild it. |
| 2 | Open positions on the crew schedule | Planned | High. Don't duplicate planned work. | Fold into the Riverside Tech Expo change |
| 3 | Planner cost view (quote vs. billed vs. change orders) | Partial | Worth developing further | Must never show labor pay or labor invoices |
| 4 | Opt-in .ics calendar feed | New | Good early enhancement | Security requirements in section 6. Would back up the "Calendar sync" feature listed in Freelancer Pro. |
| 5 | Hours signed off by every party | Unknown | — | Extends `review_hours` |
| 6 | Accounting CSV export for companies | Partial | — | |
| 7 | Monday.com, Outlook, AI shift-filling | New | — | Only when pilot users ask |

Dropped from revision 1 because they already exist: certification expiry and blocking (exists for safety-sensitive positions), and rentals between companies (exists, request and quote only).

---

## 9. Uncertainties and gaps

- LASSO, Cvent and Teambridge prices aren't published. The Cvent range is a third-party estimate.
- **Cvent Reposite wasn't assessed** (its page didn't load).
- Who employs Instawork's workers wasn't verified (its FAQ didn't load).
- Not confirmed whether Google treats `calendar.app.created` as sensitive.
- No primary data on AV labor rates or no-show rates in Florida.
- The implementation matrix comes from a code search of `main`. Unmerged branches and the live database weren't checked.
- Pain-point surveys mostly cover corporate and association planners. **[Rec.]** Interview 5–10 pilot companies.

## 10. Governance note (no action taken)

`docs/ai-collaboration/AUTONOMY.md` and `docs/HANDOFF-PERPLEXITY.md` name **Geovani Lopez** as owner. The onboarding instructions given to Perplexity on 2026-12-10 name **Sondley Cajuste** as founder. I haven't changed any governance document. Clarification has been requested from the account owner.

## 11. Revision history

- **Rev 1 (2026-12-10):** first draft.
- **Rev 2 (2026-12-10), after ChatGPT's review on PR #17:**
  1. Recorded the existing plan catalog as the baseline. My own pricing ideas are now labeled hypotheses.
  2. Qualified competitor claims to the products reviewed and their public pages. Kept the Reposite gap. Separated Booked AV's labor-company bids from worker-only marketplaces.
  3. Corrected legal and tax facts: the Labor Department's final rule (Nov 19, 2026, effective Jan 22, 2027), the $2,000 1099-NEC/MISC threshold vs. 1099-K and who files under each payment flow, and the federal (FCC rule effective Nov 25, 2026) and Florida text-message rules.
  4. Added security requirements for the .ics feed and third-party file links.
  5. Spelled out the Stripe fee models, the assumptions behind the worked example, who pays, and the currency and billing period for each vendor. Separated Monday.com's API call limits from its integration-action allowance.
  6. Added the implementation matrix (section 2).
  7. Added the governance note.

## 12. Completion report (TOKEN_POLICY format)

- **Task:** Issue #13, revision 2
- **Status:** Ready for ChatGPT re-review
- **Changed files:** `docs/research/2026-12-10-issue-13-competitor-analysis.md` only
- **Tests:** Not applicable (research only)
- **Blockers:** None. Gaps are in section 9.
- **Next action:** ChatGPT re-review. Owner decisions on the pricing hypotheses and governance. A lawyer or CPA on section 7.
- **Measured usage:** Not available to me. Not estimated.

— Perplexity | MyAVSpace Research & Competitive Intelligence Agent
