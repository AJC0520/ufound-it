-- MySQL schema for sightings and application-user activity.

CREATE TABLE IF NOT EXISTS LOCATIONS (
    LOCATION_ID INT NOT NULL AUTO_INCREMENT,
    CITY VARCHAR(255) NOT NULL DEFAULT '',
    STATE VARCHAR(255) NULL,
    COUNTRY VARCHAR(255) NULL,
    -- TRUE when the city names another country than COUNTRY, e.g.
    -- "demming (canada)" in "us". Mostly the dataset's coordinates put it in
    -- a same-named place elsewhere, so the app says the location may be
    -- wrong. Existing databases get it from migrations/005 and 006.
    LOCATION_UNCERTAIN BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (LOCATION_ID),
    -- A plain unique key treats every NULL as different, so two places with
    -- no state could both be inserted. Keying on '' instead of NULL makes
    -- them collide. Existing databases get it from migrations/009.
    UNIQUE KEY UQ_LOCATIONS_CITY_STATE_COUNTRY (
        CITY, (COALESCE(STATE, '')), (COALESCE(COUNTRY, ''))
    ),
    KEY IDX_LOCATIONS_STATE (STATE),
    KEY IDX_LOCATIONS_COUNTRY (COUNTRY)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE LOCATIONS
    MODIFY COLUMN STATE VARCHAR(255) NULL,
    MODIFY COLUMN COUNTRY VARCHAR(255) NULL;

UPDATE LOCATIONS SET STATE = NULL WHERE STATE = '';
UPDATE LOCATIONS SET COUNTRY = NULL WHERE COUNTRY = '';

CREATE TABLE IF NOT EXISTS SHAPES (
    SHAPE_ID INT NOT NULL AUTO_INCREMENT,
    NAME VARCHAR(100) NOT NULL,
    PRIMARY KEY (SHAPE_ID),
    UNIQUE KEY UQ_SHAPES_NAME (NAME)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE LOCATIONS
    CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE SHAPES
    CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS USERS (
    USER_ID INT NOT NULL AUTO_INCREMENT,
    -- The SHA-256 hash of the user's secret key, never the key itself.
    KEY_HASH VARCHAR(255) NOT NULL,
    CREATED_AT TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (USER_ID),
    -- Every request with a key looks the user up by the key's hash. Existing
    -- databases get it from migrations/007-add-key-hash-index.sql and
    -- 008-trim-users.sql.
    UNIQUE KEY UQ_USERS_KEY_HASH (KEY_HASH)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS UFO_SIGHTINGS (
    UFO_SIGHTING_ID INT NOT NULL AUTO_INCREMENT,
    SIGHTING_DATETIME DATETIME NULL,
    LOCATION_ID INT NULL,
    SHAPE_ID INT NULL,
    DURATION_SECONDS INT NULL,
    DURATION_HOURS_MIN INT NULL,
    COMMENTS TEXT NULL,
    DATE_POSTED DATETIME NULL,
    LATITUDE DECIMAL(9,6) NULL,
    LONGITUDE DECIMAL(9,6) NULL,
    CREATED_BY_USER_ID INT NULL,
    -- TRUE for rows created through the createSighting mutation, FALSE for
    -- rows imported from the NUFORC dataset. Kept separate from
    -- CREATED_BY_USER_ID because sightings can be submitted without login.
    IS_USER_SUBMITTED BOOLEAN NOT NULL DEFAULT FALSE,
    -- The day of the year, for "On this day". MONTH() and DAY() of the date
    -- can't use the date index, so the query filters on these instead.
    -- Virtual, so they take space only in the index.
    SIGHTING_MONTH TINYINT UNSIGNED
        GENERATED ALWAYS AS (MONTH(SIGHTING_DATETIME)) VIRTUAL,
    SIGHTING_DAY TINYINT UNSIGNED
        GENERATED ALWAYS AS (DAY(SIGHTING_DATETIME)) VIRTUAL,
    PRIMARY KEY (UFO_SIGHTING_ID),
    KEY IDX_SIGHTINGS_DATETIME (SIGHTING_DATETIME),
    -- Serves "On this day": the count reads only the index, and the date
    -- after month and day gives the oldest sightings in order, so the query
    -- stops after the first few. Existing databases get it from
    -- migrations/010-add-month-day-index.sql.
    KEY IDX_SIGHTINGS_MONTH_DAY (SIGHTING_MONTH, SIGHTING_DAY, SIGHTING_DATETIME),
    -- Serves the "Recently submitted" sort and its paging. InnoDB adds the
    -- primary key to every index, so it also orders ties by id. Existing
    -- databases get it from migrations/003-add-date-posted-index.sql.
    KEY IDX_SIGHTINGS_DATE_POSTED (DATE_POSTED),
    -- Serves the map: the groups and the list of an area both ask for a box
    -- of latitudes and longitudes. Existing databases get it from
    -- migrations/004-add-position-index.sql.
    KEY IDX_SIGHTINGS_POSITION (LATITUDE, LONGITUDE),
    KEY IDX_SIGHTINGS_LOCATION (LOCATION_ID),
    KEY IDX_SIGHTINGS_SHAPE (SHAPE_ID),
    -- Lets search match whole words in the comments without reading every
    -- row. Existing databases get it from migrations/001-add-comments-fulltext.sql.
    FULLTEXT KEY FT_SIGHTINGS_COMMENTS (COMMENTS),
    CONSTRAINT FK_SIGHTINGS_LOCATION
        FOREIGN KEY (LOCATION_ID) REFERENCES LOCATIONS(LOCATION_ID),
    CONSTRAINT FK_SIGHTINGS_SHAPE
        FOREIGN KEY (SHAPE_ID) REFERENCES SHAPES(SHAPE_ID),
    CONSTRAINT FK_SIGHTINGS_CREATOR
        FOREIGN KEY (CREATED_BY_USER_ID) REFERENCES USERS(USER_ID)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS FAVORITES (
    USER_ID INT NOT NULL,
    UFO_SIGHTING_ID INT NOT NULL,
    CREATED_AT TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (USER_ID, UFO_SIGHTING_ID),
    CONSTRAINT FK_FAVORITES_USER
        FOREIGN KEY (USER_ID) REFERENCES USERS(USER_ID)
        ON DELETE CASCADE,
    CONSTRAINT FK_FAVORITES_SIGHTING
        FOREIGN KEY (UFO_SIGHTING_ID) REFERENCES UFO_SIGHTINGS(UFO_SIGHTING_ID)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;



