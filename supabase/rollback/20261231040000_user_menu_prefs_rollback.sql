-- Rollback for 20261231040000_user_menu_prefs. Run by hand only, after Geovani approves.
-- Turn the menu_organizer switch off first. Dropping the table removes everyone's saved menu order; menus go back to
-- their defaults (the app treats a missing function as "no preferences"). No other table is touched.
begin;
drop function public.my_menu_prefs(), public.my_menu_save(text, text[], text[]), public.my_menu_reset(text);
drop table public.user_menu_prefs;
commit;
