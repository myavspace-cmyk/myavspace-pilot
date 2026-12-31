# Company Admin panel

Owner direction (Issue #12, 2026-12-31): every paid company's admins get their own admin panel, "everything MAVS Admin
has, on a smaller scale" for their own people. Switch: `company_admin` in `MAVS_FEATURES` (off).

## Phase 1 (this PR)
- **Who:** every admin of a production, labor or event-planner company on a paid plan.
  - While billing is in practice mode, "paid" means the company chose a paid plan (monthly price or percentage), in trial or active, not expired.
- **Panel** (`/company-admin`, menu "Company Admin"):
  - company branding: logo, color, slogan (the existing editor, reused);
  - the company's own **sign-in link**;
  - an activity log.
- **Sign-in link** (`/login/<name>`):
  - the normal sign-in, shown with the company's logo or name, its color, and "Powered by MyAVSpace";
  - off until an admin turns it on;
  - while it's on, the company's name, slogan and logo are visible to anyone with the link;
  - it stops working by itself if the company leaves its paid plan, is moderated, or branding is switched off platform-wide;
  - names: 3–40 lowercase letters, numbers and single dashes; unique; MyAVSpace and app names are reserved.
- **Activity log:** sign-in link changes, with who and when. It can't be changed.

## Later phases (to scope with the owner)
- People and approvals
- Announcements (in-app, phone, email)
- Notification settings
- Security (who has admin)
- Reports

## Release (each step needs owner approval)
1. Merge.
2. Apply `20261231010000_company_admin_signin.sql`.
3. Add `company_admin` to `MAVS_FEATURES` and redeploy.

## Tests
- `tests/unit/company-admin.test.mjs`
- `tests/db/company-admin/run.sh`: 20 checks.
