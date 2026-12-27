# Navigation and phone customization

Super Admin → Customization controls the header and bottom bar heights, header
and sidebar logo heights, the platform logo, both menus, and phone install
metadata. Menu items retain the account's existing route permissions. External
links must use HTTPS. The profile opens from the account row at the bottom of
the sidebar or phone drawer.

The platform logo is shown in navigation for independent freelancers. Company
members see their company logo or name. Company administrators manage logos
under Team & invites for production, labor and planner organizations.

## Rollout

The SQL migration is proposed for separate database review and application.
No database or deployment changes are made by this PR. Until it is applied,
the app uses its built-in navigation defaults. Company branding retains its
existing `company_branding` deployment and database switches. Confirm both
are enabled through the approved release process before expecting company
logo uploads and colors to appear.

The phone install button uses the browser's install prompt when available.
iOS and browsers without a prompt show Add to Home Screen instructions.
Installation requires HTTPS. The manifest uses the bundled app icon and
Super Admin's app name, short name and theme color. The service worker does
not store authenticated pages or API responses.

The personal favicon migration may be absent in production. The UI migration
checks whether its write function exists before revoking access. Do not run a
broad migration push to fill unrelated migration gaps. Reconcile the migration
history using the approved release procedure.
