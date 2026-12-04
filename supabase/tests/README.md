# Database checks

SQL checks that run against a **staging branch only** (never live). They create fictional
companies and people, act as each person, and record PASS/FAIL.

- `phase1_check.sql`: internal labor team, splitting a position between the internal team and
  outside providers, each provider seeing only its own crew, pay and phone numbers, and handing
  people back, to-do lists, and who gets staffing notices.
- `phase1_cleanup.sql`: removes the fictional data afterward.

Run them in the Supabase SQL editor for the staging branch, or through the Supabase tools.
