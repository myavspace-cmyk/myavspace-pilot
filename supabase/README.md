# Supabase

`migrations/` mirrors the pilot project's migration history (`supabase_migrations.schema_migrations`) one file per entry, same version and name, same SQL. Keep them in step: every database change goes in a new file here and is applied as a migration with the same version, never as an ad-hoc SQL run.

History was repaired on Dec 4, 2026: the six Master AV Position Directory changes (`av_*`) had been run directly and were recorded afterwards as versions 20261202050000 to 20261202055000, without re-running them.

`20261204050000_security_and_fk_indexes.sql` is written but not yet applied.

Pilot seed data (fictional): five companies (Harbor & Pine Events, Brightline Productions, MAVS Ventures, Coastline Crew Co, Summit Ridge Events), two shows (Northwind Partner Summit, Cedar Point Gala), and six test accounts on example.com addresses. Test account passwords are not stored in this repo. `seed-av-directory.sql` and `seed-av-links.sql` load the position directory data.
