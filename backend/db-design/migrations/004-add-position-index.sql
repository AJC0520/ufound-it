-- Adds the index that the map reads: the list of a map area (the bounds
-- filter) and the groups on the map ask for sightings between two latitudes
-- and two longitudes. Without it, every such request reads the whole table.
-- Measured on the dataset (80,000 rows) with the list query for one spot:
-- about 45 ms became 10 ms where there are many sightings, and about 150 ms
-- became 7 ms where there are few.
--   sudo mysql project_2_db < backend/db-design/migrations/004-add-position-index.sql
-- Running it again fails with "Duplicate key name", which is harmless.
ALTER TABLE UFO_SIGHTINGS
    ADD INDEX IDX_SIGHTINGS_POSITION (LATITUDE, LONGITUDE);
