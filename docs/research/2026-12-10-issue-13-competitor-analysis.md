# Competitor analysis and planner needs (Issue #13)

- **Author:** Perplexity, Research & Competitive Intelligence Agent
- **Research date:** 2026-12-10 (America/New_York). All sources below were accessed on this date unless noted.
- **Issue:** [#13](https://github.com/myavspace-cmyk/myavspace-pilot/issues/13)
- **Status:** For ChatGPT review. Nothing here is approved for implementation.

**How to read this report.** Each claim is labeled:
- **[Fact]** comes from the vendor's own page or a primary source (government, standards body, official docs).
- **[Third-party]** comes from a survey, trade press or a review site. It's reliable enough to use, but it isn't the vendor's own statement.
- **[Estimate]** is my calculation or inference. The working is shown.
- **[Recommendation]** is my opinion, for ChatGPT and the owner to decide on.

Prices are list prices as shown on the date above, excluding tax. "Quote-based" means no public price.

---

## 1. Summary

1. **No reviewed product covers MyAVSpace's whole multi-company workflow.** That workflow runs from the planner approving a quote, to the production company, to the labor company, to the freelancer, with each party seeing only its own data. Ops tools (LASSO, Rentman, Flex, Current RMS, HireHop, Workstaff, Teambridge, Filmo, Stagera) run inside one company. Marketplaces (BookACrew, LASSO Crew Marketplace, Booked AV, FreelanceAudioVisual.com, Instawork) connect buyers to individual workers. **[Estimate, based on the pages reviewed]**
2. **The labor-company (broker) layer is the clearest gap.** Booked AV is the only product found that lets clients send crew requests out to labor companies for bids, and Booked AV labels that feature "experimental" ([Booked AV](https://bookedav.com/)). LASSO's marketplace makes LASSO itself the employer: its crew are LASSO W-2 employees ([LASSO Talent](https://www.lasso.io/talent)). That puts LASSO in competition with labor companies rather than serving them. **[Fact + Estimate]**
3. **Planners are under budget pressure, and AV is one of the named cost drivers.** 79% of corporate planners say expenses rose at least 5% year over year, and the survey names AV among the causes ([Skift Meetings, Sep 2026](https://meetings.skift.com/reports/corporate-meetings-in-2026/)). 61.9% of event professionals name budget as their top challenge ([EventsAir State of Events 2026](https://www.eventsair.com/resources/state-of-events-report)). **[Third-party]** Showing planners staffing status and cost in real time is a selling point no reviewed tool offers them directly.
4. **Pricing in the market splits into three models:** per-user SaaS (Rentman, Current RMS, HireHop, FreelanceAudioVisual.com), flat or quote-based enterprise pricing (Flex, LASSO, Cvent), and marketplace commissions (BookACrew takes 20% or 15% from crew). Details are in section 4.
5. **Top integrations to build first:** a read-only calendar feed (.ics), accounting export, and Stripe Connect payouts (once the owner approves billing). Monday.com and Microsoft calendar sync are lower priority.
6. **Main risks to resolve with counsel before launch:** worker classification (a new federal rule was proposed in Feb 2026, and California applies its ABC test), new 1099 thresholds, GPS and location data, SMS consent, and Google's verification process for calendar and Drive access.

---

## 2. Competitor comparison

### 2.1 The four named in the issue

| | BookACrew | LASSO | Rentman | Cvent |
|---|---|---|---|---|
| What it is | On-demand AV crew marketplace, New York City only ([BookACrew](https://bookacrew.app/)) | Modular ops platform for event production companies: crew, inventory, finance, events, AI ([LASSO pricing](https://www.lasso.io/pricing)) | Ops platform for rental and production companies: inventory, crew, transport ([Rentman pricing](https://rentman.io/pricing)) | Enterprise platform for planners: registration, attendee app, check-in, venue sourcing ([Cvent pricing](https://www.cvent.com/en/event-management-software/cvent-pricing)) |
| Main customer | Venues, planners, production companies, agencies | Production companies, staffing firms, venues, universities | AV and rental companies, in 70+ countries ([Rentman crew](https://rentman.io/products/crew-scheduling-software)) | Corporate and association event planners |
| Pricing | Free for clients to post. Client Premium $19.99/mo or $199/yr. Crew Pro $9.99/mo ([BookACrew Terms](https://bookacrew.app/terms)) | Quote-based, priced by module ([LASSO pricing](https://www.lasso.io/pricing)) | €39/mo platform fee, plus Crew at €14, €19 or €24 per power user per month. Basic crew accounts are free ([Rentman crew pricing](https://rentman.io/pricing/crew)) | Quote-based ([Cvent pricing](https://www.cvent.com/en/event-management-software/cvent-pricing)). One third-party estimate puts the annual license at $20K to $79K+ ([Docket](https://www.docket.io/resources/research/cvent-pricing)) **[Third-party]** |
| Take rate | 20% of each booking from Standard crew, 15% from Elite crew ([Terms](https://bookacrew.app/terms)) | Marketplace labor is billed by the minute, with fees included in the invoice. No percentage is stated ([LASSO Talent](https://www.lasso.io/talent)) | None stated | None stated |
| Key features | Clients post gigs and crew apply. Full-day card hold. GPS check-in within 500 ft. Billing on exact hours. 72-hour dispute window ([Terms](https://bookacrew.app/terms)) | Scheduling, bulk confirmations, time tracking, multi-state payroll, travel, crew marketplace, Shoflo Rundown, AI agent ([LASSO crew](https://www.lasso.io/crew-management), [pricing](https://www.lasso.io/pricing)) | Crew planner filtered by skill and availability, crew app, bulk invites, first-come offers, planned vs. actual hours ([Rentman crew](https://rentman.io/products/crew-scheduling-software)) | Registration, Attendee Hub, OnArrival check-in, venue sourcing, event diagramming ([Cvent pricing](https://www.cvent.com/en/event-management-software/cvent-pricing)) |
| Integrations | Stripe and Stripe Connect only ([For clients](https://bookacrew.app/for-clients)) | CRM integration and an API, with few specifics given ([LASSO](https://www.lasso.io/)) | QuickBooks Online, Xero, Exact Online, Zapier, public API ([Rentman crew](https://rentman.io/products/crew-scheduling-software), [crew communication](https://rentman.io/solutions/event-crew-communication-software)) | Salesforce, Marketo, HubSpot, Concur, Zoom, Teams, Webex, REST API with webhooks ([Cvent integrations](https://www.cvent.com/en/event-management-software/cvent-integrations), [Developer Hub](https://developers.cvent.com/docs)) |
| Weak spots for MyAVSpace to target | NYC only. Individual gigs, with no show-level plan, gear or labor-company layer | Expensive, sold through sales calls. Its marketplace employs crew directly, which competes with labor companies | Per-power-user pricing grows with every planner. No marketplace outside the invite-only Enterprise tier | Doesn't do AV crew or gear. Works with AV vendors without running them |

### 2.2 Other relevant competitors

| Product | Type | Pricing (list) | Worth noting |
|---|---|---|---|
| **Flex Rental Solutions** | AV rental and inventory system | From $510/mo with unlimited users. 30-day trial ([Flex](https://www.flexrentalsolutions.com/)) | Says it isn't a fit for teams of 1–2, budgets under $300/mo, or first-year businesses. That leaves room for a lower-priced option. QuickBooks, DocuSign, Flex Payments. |
| **Current RMS** | Rental system (Kerridge Commercial Systems) | $84.50/mo for the first user, $52.50 for each additional user ([Current RMS](https://www.current-rms.com/pricing)) | No setup fee. Support included. |
| **HireHop** | Rental system for AV and events | Free Starter plan. Professional is £46 for the first user and £23 per additional user ([HireHop](https://hirehop.com/pricing/)) | API only on the Enterprise tier. |
| **Goodshuffle Pro** | Event rental, aimed at party and decor rentals | Lite $39/mo. Standard $99/mo billed yearly or $139/mo monthly. QuickBooks add-on $39–49/mo ([Goodshuffle](https://pro.goodshuffle.com/pricing)) | Supports subrentals. Google Calendar and Google Maps included. |
| **Workstaff** | Event staffing workforce app | Free for up to 5 workers. Pro $99 and Max $139 per manager per month ([Workstaff](https://workstaff.app/pricing)) | Charges per manager seat, plus pricing tiers by number of active workers. |
| **Teambridge** | Live-event workforce management | Quote-based ([Teambridge](https://www.teambridge.com/industry/live-events/event-production)) | AI agents fill open positions and handle arrivals and timecards. Its "Helios" AI admin is in beta. |
| **Filmo** | Crew, equipment and transport, EU-based | From €39 per user per month, billed yearly ([Filmo](https://www.filmo.io/industries/event-staffing)) | Blocks a callout if the worker's certification has lapsed. Xero, QuickBooks, Sage, Stripe, Slack. |
| **Stagera** | Crew management | Not stated. 15-day free trial ([Stagera](https://stagera.ai/crew-management-software/)) | Alerts when certifications are about to expire. |
| **Booked AV** | National AV crew marketplace | $25 per job post (up to 10 positions). Labor companies bid for free ([Booked AV](https://bookedav.com/)) | **Closest to MyAVSpace's model.** Has a Crew Manager tool and an Open Bid Market where labor companies bid on crew requests. That market is labeled experimental, and broker coverage varies by area. |
| **FreelanceAudioVisual.com** | National AV directory plus show tools | Free for technicians. Companies pay $9.99 per seat per month during beta, rising to $14.99 later. No commission ([FAV for companies](https://freelanceaudiovisual.com/for-companies)) | Launched April 2026, still in beta. Drag-and-drop labor grid, crew-call PDFs that can be accepted from an email link, Google Calendar and Gmail connections ([FAV](https://freelanceaudiovisual.com/)). |
| **Instawork** | General hourly staffing marketplace | One all-inclusive hourly rate per shift. No subscription ([Instawork](https://www.instawork.com/pricing)) | Covers events but isn't AV-specific. Includes background checks. |

**Market patterns [Estimate]:**
- Several products started in 2026 or are still in beta: FreelanceAudioVisual.com, Booked AV's bid market, Teambridge Helios.
- AV crew software is drawing new entrants. Dedicated AV marketplaces are thin outside top markets: BookACrew is NYC-only, and LASSO says its crew marketplace covers the top 25 US event markets ([LASSO Talent](https://www.lasso.io/talent)).
- AI agents for filling shifts are becoming standard in ops tools (LASSO Intelligence, Teambridge).

---

## 3. Planner and production pain points

| Pain point | Evidence | What MyAVSpace could do about it |
|---|---|---|
| Budget pressure and rising AV costs | 79% of corporate planners report expenses up at least 5%. 47% have flat budgets and 19% have cuts. AV is named as a cost driver (n=111) ([Skift](https://meetings.skift.com/reports/corporate-meetings-in-2026/)). 9 in 10 say inflation has affected their events, including AV spending ([Convene/PCMA, Nov 2026](https://www.pcma.org/convene-meetings-market-survey-2026/)). **[Third-party]** | Show the planner a live labor cost against the approved quote. Make change orders explicit. |
| Planners rely on outside vendors, including AV | 95% use on-site event support vendors. 52% often or always use AV and production vendors (n=1,650+, July 2025) ([Cvent 2026 Planner Sourcing Report](https://eu-assets.contentstack.com/v3/assets/blt725d5e066dc2264b/bltf2f4b1a31e6f0505/6a7cab00d16fc34f6d35717b/2026_Cvent_Global_Planner_Sourcing_Report.pdf)). **[Third-party]** | Make planners free users who approve and follow the work, so production companies bring them onto the platform. |
| Inexperienced staff and shortages | 42% of planners feel venue staffing shortages mainly as inexperienced staff ([Cvent report](https://eu-assets.contentstack.com/v3/assets/blt725d5e066dc2264b/bltf2f4b1a31e6f0505/6a7cab00d16fc34f6d35717b/2026_Cvent_Global_Planner_Sourcing_Report.pdf)). A trade blog calls the crew shortage "structural" and cites an AVIXA estimate of a 2M+ global workforce gap ([GearSource](https://gearsource.com/blog/crew-shortage-live-events-honest-2026)). Integrators say they're all hiring from "the same small pool" ([AVNetwork, Dec 3 2026](https://www.avnetwork.com/news/top-integrators-2026-workforce-challenges)). **[Third-party, opinion-heavy]** | Verified skill badges (the skills quiz already exists in the app). Display reliability and on-time history. Use open positions to recruit new crew. |
| Software gets in the way | 20% of planners say technology hinders venue sourcing ([Cvent report](https://eu-assets.contentstack.com/v3/assets/blt725d5e066dc2264b/bltf2f4b1a31e6f0505/6a7cab00d16fc34f6d35717b/2026_Cvent_Global_Planner_Sourcing_Report.pdf)). In a vendor survey, planners complain about disconnected tools and copying data between them, and 71% don't pay for planning software (n=750, 2025) ([EventPlanner.ai](https://eventplanner.ai/survey)). **[Third-party; the second source is a vendor with a commercial interest]** | Planner access should need no setup. Send things they can use outside the app: calendar feeds, PDFs, email approvals. |
| Crew no-shows and disputes over hours | Every crew product reviewed has check-in or time tracking. BookACrew bills on GPS-verified hours and allows disputes within 72 hours ([Terms](https://bookacrew.app/terms)). LASSO automates reconciliation after the event ([Talent](https://www.lasso.io/talent)). **[Fact]** | The app already has show-day and wrap check-in. Add an approved-hours record that planner, production and labor all sign off on. |

**Gaps in the evidence:** I found no primary survey that measures AV labor rates or no-show rates in Florida or nationally. BookACrew's NYC rate card is the only public rate list, and BookACrew calls it a historical guide, not set pricing ([BookACrew](https://bookacrew.app/)).

---

## 4. Pricing models

| Model | Who uses it | Pros and cons for MyAVSpace |
|---|---|---|
| Per user or per power user | Rentman, Current RMS, HireHop, Filmo, FreelanceAudioVisual.com | Predictable revenue. But every extra coordinator costs the customer more, so they share logins. |
| Per manager, with tiers by active workers | Workstaff | Free up to 5 workers is an easy way in. Tiers make customers watch their worker count. |
| Flat or quote-based | Flex ($510+/mo), LASSO, Cvent, Teambridge | High contract value but a long sales cycle. Flex says it isn't for small teams or tight budgets ([Flex](https://www.flexrentalsolutions.com/)). |
| Commission on bookings | BookACrew (20% or 15% from crew) | Grows with volume and suits one-off gigs. Customers may arrange repeat work off the platform (BookACrew's terms explicitly have no non-circumvention clause ([Terms](https://bookacrew.app/terms))). |
| Per post, or a single all-inclusive rate | Booked AV ($25 per post), Instawork, LASSO Talent | Easy to understand. A single all-inclusive rate means the platform acts as employer of record. |

**Cost of processing payments [Estimate].** Stripe's standard US card fee is 2.9% + $0.30 ([Stripe](https://stripe.com/pricing)). When the platform sets its own pricing on Stripe Connect, Stripe adds $2 per account that receives a payout that month, plus 0.25% + $0.25 per payout. If Stripe sets the pricing, those platform fees go away ([Stripe Connect](https://stripe.com/connect/pricing)). Example: a $1,000 card payment that becomes one payout to one crew member that month:
- \(29.30 + 2.75 + 2.00 = \$34.05\), or about 3.4%, before any MyAVSpace fee.

ACH or invoice payments would cost less. I haven't priced them here.

**[Recommendation]** These are for owner approval. They're major pricing decisions under AUTONOMY.md.
- **Free for freelancers and planners.** They're the network that pulls in paying companies.
- **Charge production and labor companies a subscription per company, with unlimited crew and coordinators.** Avoid per-seat pricing. That's a direct contrast with Rentman's and Workstaff's per-seat models.
- **Add an optional, disclosed transaction fee only after Stripe is live.** Charge it to the buyer rather than the crew. BookACrew takes its cut from crew pay, and crew may resent that.
- **Before setting prices, test willingness to pay with the pilot companies.** No public benchmark exists for labor-company software.

---

## 5. Integrations

| Priority | Integration | Facts | Effort and risk [Estimate] |
|---|---|---|---|
| **P1** | Read-only calendar feed (.ics) for each freelancer | iCalendar (RFC 5545) is an open format that works with any calendar service ([RFC 5545](https://datatracker.ietf.org/doc/html/rfc5545)) | Low effort. No OAuth and no Google review. The feed link must be secret and revocable, because it reveals show locations. |
| **P1** | Stripe Connect payouts (already planned, billing is currently off) | Fees as in section 4 ([Stripe Connect](https://stripe.com/connect/pricing)). BookACrew and Filmo use Stripe. | Medium effort. Needs owner approval. Keep the existing rule that pay is visible only to the labor company and the freelancer. |
| **P2** | Accounting export (QuickBooks Online, Xero) | Rentman, Flex, Filmo and Goodshuffle all offer one. Goodshuffle charges $39–49/mo for its QuickBooks add-on ([Goodshuffle](https://pro.goodshuffle.com/pricing)). | Start with CSV or IIF export. A direct API integration can come later. |
| **P2** | Two-way Google Calendar sync | Google offers narrow scopes. For example, `calendar.app.created` only touches calendars the app creates ([Google Calendar scopes](https://developers.google.com/workspace/calendar/api/auth)). Public apps that use sensitive scopes must pass Google verification, including a demo video ([Google Cloud Help](https://support.google.com/cloud/answer/13464321)). FreelanceAudioVisual.com says it only manages events it created ([FAV](https://freelanceaudiovisual.com/)). | Medium effort. Use the narrowest scope. Unverified: whether `calendar.app.created` counts as "sensitive". |
| **P2** | File storage pickers (Google Drive, Dropbox, Box, OneDrive) | Dropbox Chooser needs no production approval, and its direct links expire after 4 hours ([Dropbox](https://www.dropbox.com/developers/chooser)). Box Picker ([Box](https://developer.box.com/guides/embed/ui-elements/picker/)). OneDrive's picker only shows files the user can already access ([Microsoft](https://learn.microsoft.com/en-us/onedrive/developer/controls/file-pickers/)). Google Picker ([Google](https://developers.google.com/workspace/drive/api/guides/picker)). | Low to medium effort. Link to files where possible rather than copying them into storage. That cuts storage and privacy exposure. |
| **P2** | Email (Resend, already built in Phase 11) | Free plan: 3,000 emails/mo with a 100/day cap. Pro: $20/mo for 50,000 ([Resend](https://resend.com/pricing)). | The 100/day cap could block crew offers and reminders on a busy show day. Plan for Pro before real launch. That's a paid service, so it needs owner approval. |
| **P3** | Microsoft 365 / Outlook calendar | Graph API supports events, change notifications and free/busy lookups ([Microsoft Graph](https://learn.microsoft.com/en-us/graph/outlook-calendar-concept-overview)) | Build when a corporate planner asks for it. The .ics feed covers Outlook in the meantime. |
| **P3** | Monday.com | Plans: Free $0 (2 seats), Basic $9, Standard $12, Pro $19 per seat per month, billed yearly. API calls per day: Free 200, Standard 1,000, Pro 10,000. Integration actions per month: Standard 250, Pro 25,000 ([monday pricing](https://monday.com/pricing), [rate limits](https://developer.monday.com/api-reference/docs/rate-limits)). Public apps can be listed on monday's marketplace ([monday apps](https://developer.monday.com/apps/docs/intro)). | One-way push of show status to a monday board. Standard's 250 actions a month is easy to exceed, so batch the updates. Build only if pilot companies actually use monday. |
| **P3** | Text messages (Twilio, not started) | $0.0083 per outbound message segment, plus carrier fees of $0.0035–$0.005. A2P 10DLC registration fees apply, but the amount isn't listed ([Twilio](https://www.twilio.com/en-us/sms/pricing/us)). | Cheap per message, but consent rules apply (see section 6). |

---

## 6. Security, privacy and regulatory risks

This is research, not legal advice. Items marked **Counsel** need a lawyer's review before launch.

| Risk | Facts | Suggested handling [Recommendation] |
|---|---|---|
| **Worker classification (Counsel)** | The Department of Labor proposed a new contractor-status rule on Feb 26, 2026 (91 FR 9932). Comments closed Apr 28, 2026. The 2024 rule is still the latest final rule listed ([DOL](https://www.dol.gov/agencies/whd/flsa/misclassification/rulemaking)). California presumes a worker is an employee unless all three parts of its ABC test are met ([CA Labor](https://www.labor.ca.gov/employmentstatus/abctest/)). | Keep the labor company as the party that sets pay and controls the work. MyAVSpace stays the software. Avoid LASSO-style employer-of-record unless that's a deliberate business decision. |
| **Tax reporting** | For payments after Dec 31, 2025, the 1099-NEC/MISC threshold is $2,000 ([IRS Bulletin 2026-19](https://www.irs.gov/irb/2026-19_IRB)). Payment platforms must file 1099-K when a payee receives over $20,000 across more than 200 transactions ([IRS](https://www.irs.gov/businesses/understanding-your-form-1099-k)). | If MyAVSpace moves money, decide whether Stripe or MyAVSpace files 1099-K. Under Stripe-handled pricing, Stripe charges no tax-reporting fee ([Stripe Connect](https://stripe.com/connect/pricing)). |
| **Location data** | BookACrew keeps a GPS geofence running for the whole shift and auto-checks crew out after 2 hours outside it ([For clients](https://bookacrew.app/for-clients)). | Record location only at check-in and check-out, never continuously. Disclose it, keep it briefly, and show it only to the labor company. |
| **State privacy laws (Counsel)** | Florida's Digital Bill of Rights only applies to companies with over $1B in revenue, so it almost certainly doesn't apply to MyAVSpace now ([Fla. Stat. 501.702](https://www.flsenate.gov/Laws/Statutes/2024/501.702)). California's updated CCPA regulations took effect Jan 1, 2026 and include rules on automated decision-making ([CPPA](https://cppa.ca.gov/regulations/)). | Publish the privacy policy (open item #7 in the handoff). If AI ends up ranking or auto-selecting crew, revisit the CCPA automated-decision rules before launching in California. |
| **Background checks** | Employers using background reports must give a stand-alone notice, get written permission, and follow adverse-action steps before rejecting someone ([FTC](https://www.ftc.gov/business-guidance/resources/using-consumer-reports-what-employers-need-know)). | If checks are added, use an FCRA-compliant provider that handles the notice and consent steps. Don't store the reports in MyAVSpace. |
| **Text messages** | Commercial texts sent by autodialer need prior written consent. People can opt out "in any reasonable manner" ([FCC](https://www.fcc.gov/consumers/guides/stop-unwanted-robocalls-and-texts)). | Capture SMS consent separately from email consent. Honor STOP. Keep a log of consent. |
| **Google data access** | Google user data may only be used for features the user can see. Restricted scopes need an annual security assessment ([Google Cloud Help](https://support.google.com/cloud/answer/13464321)). | Don't request Gmail or full Drive access. Use pickers and narrow calendar scopes. |
| **Competitor data** | BookACrew's terms prohibit collecting or exporting its contact details, rates and booking history to build a competing service ([Terms](https://bookacrew.app/terms)). | Never import competitor data. Use only data users enter themselves. |

---

## 7. Prioritized opportunities [Recommendation]

| # | Opportunity | Why | Builds on | Priority |
|---|---|---|---|---|
| 1 | **Tools for labor companies:** a request-and-response flow between production and labor companies, with labor's own crew lists and pay rates | Clearest gap. Booked AV's version is experimental and LASSO competes with labor companies | Existing routing to labor companies and booking offers | P1 |
| 2 | **Open positions on the crew schedule, offered to the network** | Every competitor has open shifts or first-come offers. Already planned for the Riverside Tech Expo show | The planned open-positions change | P1 |
| 3 | **Planner budget view:** approved quote vs. current staffing cost vs. final hours | Planners' top pain is budget, and no tool reviewed shows them this | Quotes and labor billing (Phase 4) | P1 |
| 4 | **Calendar feed (.ics)** | Cheap, no Google review, works everywhere | Freelancer calendar | P1 |
| 5 | **Approved-hours record signed off by all parties** | Disputes and reconciliation are a common pain point | Wrap check-in (Phase 4) | P2 |
| 6 | **Certification and credential expiry, with a block on booking expired crew** | Filmo, Stagera and Teambridge all have it | Skills quiz and verified badges | P2 |
| 7 | **Accounting export** | Standard feature everywhere | Labor billing | P2 |
| 8 | **Gear rentals between AV companies (Phase 3)** | Goodshuffle and Flex handle subrentals only inside one company's records. I didn't find a cross-company rental network in the products reviewed (not exhaustively verified) | `phase3-rental-requests` branch | P2 |
| 9 | **Free first tier for small production companies** | Flex excludes teams of 1–2, budgets under $300/mo and first-year businesses ([Flex](https://www.flexrentalsolutions.com/)) | Plans table | P2 (needs a pricing decision) |
| 10 | **AI assistant to fill open positions** | Industry trend (LASSO Intelligence, Teambridge) | Data from items 1, 2 and 6 | P3 |
| 11 | **Monday.com and Outlook sync** | Only when pilot users ask for it | Integrations page | P3 |

## 8. Uncertainties and gaps

- LASSO, Cvent and Teambridge don't publish prices. The Cvent range above is a third-party estimate.
- BookACrew and FreelanceAudioVisual.com are young: FreelanceAudioVisual.com launched in April 2026 and is still in beta, and BookACrew doesn't say when it launched. Their prices and coverage may change quickly.
- I couldn't load Cvent's Reposite (supplier marketplace) page, so it isn't evaluated here.
- I haven't confirmed whether Google classifies the `calendar.app.created` scope as "sensitive".
- No primary data was found on AV labor rates or no-show rates in Florida.
- The pain-point surveys mostly cover corporate and association planners, not AV production or labor companies. **[Recommendation]** Interview 5–10 pilot companies to check them.

## 9. Completion report (TOKEN_POLICY format)

- **Task:** Issue #13, competitor analysis and planner needs
- **Status:** Draft complete, ready for ChatGPT review
- **Changed files:** `docs/research/2026-12-10-issue-13-competitor-analysis.md` (new). No application code touched.
- **Tests:** Not applicable (research only)
- **Blockers:** None. Gaps are listed in section 8.
- **Next action:** ChatGPT reviews and prioritizes. Pricing and legal items go to the owner.
- **Measured usage:** Not available to me. Not estimated.

— Perplexity | MyAVSpace Research & Competitive Intelligence Agent
