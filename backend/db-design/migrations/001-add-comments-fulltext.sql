-- Adds the FULLTEXT index that search uses for the comments, to a database
-- created before it was part of create-tables.sql.
--   sudo mysql project_2_db < backend/db-design/migrations/001-add-comments-fulltext.sql
-- Running it again fails with "Duplicate key name", which is harmless.
ALTER TABLE UFO_SIGHTINGS
    ADD FULLTEXT INDEX FT_SIGHTINGS_COMMENTS (COMMENTS);
