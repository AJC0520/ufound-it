-- Makes the unique key on LOCATIONS hold when STATE or COUNTRY is NULL. The
-- old key treated every NULL as different, so two submissions for the same
-- city with no state at the same time could both insert a location.
-- First merges the duplicates that already exist into the oldest row of each
-- place, since the new key cannot be added while they are there.
--   sudo mysql project_2_db < backend/db-design/migrations/009-unique-locations-without-state.sql
-- Running it again is harmless: nothing is left to merge, and the key is
-- dropped and added again unchanged.
CREATE TEMPORARY TABLE TMP_LOCATION_MERGE AS
SELECT L.LOCATION_ID AS OLD_ID, K.KEEP_ID
FROM LOCATIONS L
JOIN (
    SELECT CITY, COALESCE(STATE, '') AS STATE_KEY,
        COALESCE(COUNTRY, '') AS COUNTRY_KEY, MIN(LOCATION_ID) AS KEEP_ID
    FROM LOCATIONS
    GROUP BY CITY, STATE_KEY, COUNTRY_KEY
    HAVING COUNT(*) > 1
) K ON K.CITY = L.CITY
    AND K.STATE_KEY = COALESCE(L.STATE, '')
    AND K.COUNTRY_KEY = COALESCE(L.COUNTRY, '')
WHERE L.LOCATION_ID <> K.KEEP_ID;

START TRANSACTION;
UPDATE UFO_SIGHTINGS S
JOIN TMP_LOCATION_MERGE M ON S.LOCATION_ID = M.OLD_ID
SET S.LOCATION_ID = M.KEEP_ID;
DELETE L FROM LOCATIONS L
JOIN TMP_LOCATION_MERGE M ON L.LOCATION_ID = M.OLD_ID;
COMMIT;

DROP TEMPORARY TABLE TMP_LOCATION_MERGE;

ALTER TABLE LOCATIONS
    DROP INDEX UQ_LOCATIONS_CITY_STATE_COUNTRY,
    ADD UNIQUE KEY UQ_LOCATIONS_CITY_STATE_COUNTRY (
        CITY, (COALESCE(STATE, '')), (COALESCE(COUNTRY, ''))
    );
