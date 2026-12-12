# MyAVSpace pilot

Invite-only hosted pilot of the MyAVSpace AV crew platform. Next.js (App Router) on Vercel, Supabase for sign-in, Postgres with row-level security, and private file storage.

## What the pilot covers

One shared workflow across four companies:

1. The **planner** approves the production company's quote.
2. **Production** routes staffing positions to a labor company (MAVS Ventures).
3. **Labor** sends a booking offer, with a pay rate, to a freelancer on its crew list.
4. The **freelancer** confirms. The booking shows on the show roster and on the freelancer's calendar.

Access rules live in the database (`supabase/migrations`):

- Only people on a show (planner, production, the routed labor company, and booked crew) can open it or its files.
- Freelancer pay is stored apart from offers and is visible only to the labor company and the freelancer.
- Accounts can only be created for emails on the invite list. There is no public sign-up.
- Live billing is off. Nothing charges cards or sends invoices.

All event data is fictional.

## Running locally

```
cp .env.example .env.local   # fill in the pilot project's URL and publishable key
npm install
npm run dev
```

## Supabase settings the app expects

- Authentication → URL Configuration: Site URL = the deployed URL, and add `<deployed URL>/auth/callback` and `<deployed URL>/auth/confirm` to Redirect URLs.
- Authentication → Emails: a custom SMTP sender (Resend) and the branded templates in `supabase/templates`. App emails also need the Edge Function secrets and Vault entries in `docs/email-setup.md`.
- Keep "Allow new users to sign up" on. The invite gate in the database rejects anyone not invited; turning the switch off would also block invited people from accepting by email link.

The Claude engineering workflow is configured for testing.
