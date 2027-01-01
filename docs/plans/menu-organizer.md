# Menu organizer: slide-up workstation menu, organized by each user

Owner direction on Issue #12 (2026-12-31). Switch: `menu_organizer` in `MAVS_FEATURES` (off). It needs `workstations`
on too. With the switch off, every menu is exactly as before.

> **Update (owner, 2026-12-31):** "Organize menu" was removed from the sidebar, and saved orders are no longer read; everyone
> gets the standard order. The database table and functions stay, unused. The notes on organizing below are history.

## What changes
- **Right-side menu (phone drawer):** only the standard items everyone has: Dashboard, Messages,
  Help & support, Plans & Billing and Settings, plus **MAVS Admin** for platform admins (owner, 2026-12-31). Profile and
  Sign out stay at the bottom, and subaccounts stay too.
- **Bottom bar:** one bar in the brand color with the workstation name (for example "FREELANCER MENU", "PRODUCTION MENU")
  and an arrow. There are no shortcut slots (owner, 2026-12-31: "really simple"). Tapping it pops the workstation's full
  list up from the bottom. That list includes its
  admin pages (Team & invites, Company Admin, Account Executive) where the account has them.
- **Organize:** each user can reorder the list, hide pages and reset to the standard layout, in **Organize menu** at the
  end of the desktop sidebar. The phone popup is navigation only (owner, 2026-12-31) and follows the saved order.
- **Desktop sidebar:** follows the same order. Dashboard and Messages come first, then the user's 5
  shortcuts (outlined box), the rest of their list, and Help, Plans & Billing and Settings. "Organize menu" sits at the
  end of the sidebar.
- **Saved per user and per workstation,** so the order follows them across devices.

## Defaults
- **Default order until the user organizes.** Without saved preferences, the list starts with the workstation's usual
  5 shortcuts (including a Super Admin's custom bottom menu), then its other pages.
- **New pages are never lost.** A page added later keeps its default place after the user's saved ones.

## Safety
- **Display only.** The list is built from pages already in the account's menu, and every page keeps its own access
  checks, so a saved preference can't grant access to anything.
- **Own row only.** A user reads and writes only their own row, through `my_menu_prefs`, `my_menu_save` and
  `my_menu_reset`. The table has no direct access.
- **Input checks.** Saved items must be page paths: no query strings, no web addresses, no `//`, each once, at most 60.
- **Before the database change.** If the migration isn't applied, the menu falls back to the standard order and saving
  shows "Couldn't save your menu".

## Going live (each step needs owner approval)
1. Apply `20261231040000_user_menu_prefs.sql` with the guarded method.
2. Add `menu_organizer` to `MAVS_FEATURES` and redeploy.

Rollback: turn the switch off, then (if wanted) run `supabase/rollback/20261231040000_user_menu_prefs_rollback.sql`.
That removes the saved orders.

Tests: `tests/unit/menu-organizer.test.mjs`; `tests/db/menu-prefs/run.sh` (also run in CI).
