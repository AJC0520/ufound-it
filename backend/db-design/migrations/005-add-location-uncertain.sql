-- Adds the column that marks places whose city names another country than
-- the stored one, to a database created before it was part of
-- create-tables.sql. Every place starts as FALSE; 006-flag-uncertain-locations.py
-- then sets the conflicting ones.
--   sudo mysql project_2_db < backend/db-design/migrations/005-add-location-uncertain.sql
-- Running it again fails with "Duplicate column name", which is harmless.
ALTER TABLE LOCATIONS
    ADD COLUMN LOCATION_UNCERTAIN BOOLEAN NOT NULL DEFAULT FALSE;
