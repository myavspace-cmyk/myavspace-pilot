# Roles and access (target for Phases 1 to 3)

Draft written before any database change. Access rules are enforced in Postgres row-level security, as today.

## Companies

| Company type | Today | Target |
|---|---|---|
| Planner | `planner` org | Same |
| Production company | `production` org | Same, plus internal **Labor** and **Warehouse** departments |
| Outside labor provider | `labor` org, one per show | Same, but several can work one show |
| Rental company | none | Another AV company on MyAVSpace that receives rental orders (normally a production company acting as a vendor) |

## People and roles

| Role | Belongs to | Can see | Can do |
|---|---|---|---|
| Planner | Planner org | Their shows, quotes, invoices | Request and approve quotes, request changes |
| Production manager | Production org | Whole show: quote, full crew list, gear list, rentals | Send quotes and invoices, create staffing requests and gear lists |
| Internal labor coordinator | Production org, Labor department | All staffing requests for their company's shows; outside providers' fill status (not their pay) | Accept part or all of each position, offer work to team members and freelancers, send the remainder to outside providers, re-route declined shares |
| Team member | Production org | Their own offers, assignments, call times | Accept or decline, check in, log hours |
| Outside labor coordinator | Labor org | Only their share of each position on the shows routed to them | Offer work to their crew, report filled or unable to fill |
| Freelancer | Roster of one or more labor orgs or departments | Their own offers, assignments, pay | Accept or decline, check in, log hours, invoice |
| Warehouse manager | Production org, Warehouse department | Their company's inventory, gear lists, rentals | Build pull lists, check availability, mark prep status, order rentals |
| Rental company | Any AV company | Only rental orders sent to them | Quote, confirm, deliver, mark returned |
| MyAVSpace admin | Platform | Everything, for support | Position directory, invites, suggestions |

## Pay privacy (unchanged)

Pay rates stay in a separate table. A freelancer's pay is visible only to them and to the coordinator who offered the work. Planners and other providers never see crew pay.

## Staffing model (Phase 1)

- A staffing request has positions. Each position has a headcount.
- A position is split into **portions**: one internal portion and zero or more outside portions, each with a headcount, a coordinator org, and a status (open, offered, filled, declined).
- The internal coordinator creates the portions. A declined or short outside portion returns to the internal coordinator.
- Offers belong to a portion, not directly to the show's single labor company as today (`events.labor_org` is retired).
