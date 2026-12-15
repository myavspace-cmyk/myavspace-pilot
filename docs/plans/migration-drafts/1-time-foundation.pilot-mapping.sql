-- Reviewed mapping for the pilot's events (time-zone-mapping.md). Load in the SAME transaction, before stage 1.
-- Before running: re-run the event lookup; any event created since 2026-12-15 must be added and reviewed.
-- Cedar Point Gala: America/Denver per the recorded city; confirm the venue address first (see time-zone-mapping.md).
create temp table _tz_mapping (event_id uuid primary key, time_zone text not null) on commit drop;
insert into _tz_mapping values
  ('275212cc-c09b-4d57-8811-5f5118ac0c42', 'America/Chicago'),   -- Fall Client Mixer, Chicago, IL
  ('afceb24c-33a1-42fd-8bcd-3f6fcfa09cd9', 'America/Chicago'),   -- Harborview Leadership Retreat, Chicago, IL
  ('7ae7df1c-fb1c-49ce-a770-0fc855b5d92e', 'America/Chicago'),   -- Northwind Partner Summit, Chicago, IL
  ('c814d57d-5e2c-4eef-93aa-85d6b54bc2d5', 'America/Chicago'),   -- Riverside Tech Expo, Chicago, IL
  ('f75f4c9c-a7aa-4ad8-9140-0f17348fcd37', 'America/Chicago'),   -- Maple Leaf Awards Night, Chicago, IL
  ('07b25c70-b1e0-4158-9915-81922d2be853', 'America/Denver'),    -- Cedar Point Gala, Denver, CO (venue to confirm)
  ('266ac6b3-5f35-460b-9b70-5a87352ee9a5', 'America/Chicago');   -- Lakeview Product Launch, Austin, TX (Central)
