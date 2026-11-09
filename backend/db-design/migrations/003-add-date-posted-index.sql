-- Adds the index that the "Recently submitted" sort (POSTED_DESC) reads in
-- order, to a database created before it was part of create-tables.sql.
-- Without it, every page of that sort reads and sorts the whole table.
--   sudo mysql project_2_db < backend/db-design/migrations/003-add-date-posted-index.sql
-- Running it again fails with "Duplicate key name", which is harmless.
ALTER TABLE UFO_SIGHTINGS
    ADD INDEX IDX_SIGHTINGS_DATE_POSTED (DATE_POSTED);
