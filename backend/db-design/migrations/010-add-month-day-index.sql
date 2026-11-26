-- Adds the month and day of SIGHTING_DATETIME as generated columns with an
-- index, to a database created before they were part of create-tables.sql.
-- "On this day" asks for a day of the year in any year. Filtering on
-- MONTH() and DAY() of the date can't use the date index, so every call read
-- the whole table. The columns are virtual: they take no space in the table,
-- only in the index.
--   sudo mysql project_2_db < backend/db-design/migrations/010-add-month-day-index.sql
-- Running it again fails with "Duplicate column name", which is harmless.
ALTER TABLE UFO_SIGHTINGS
    ADD COLUMN SIGHTING_MONTH TINYINT UNSIGNED
        GENERATED ALWAYS AS (MONTH(SIGHTING_DATETIME)) VIRTUAL,
    ADD COLUMN SIGHTING_DAY TINYINT UNSIGNED
        GENERATED ALWAYS AS (DAY(SIGHTING_DATETIME)) VIRTUAL,
    ADD INDEX IDX_SIGHTINGS_MONTH_DAY
        (SIGHTING_MONTH, SIGHTING_DAY, SIGHTING_DATETIME);
