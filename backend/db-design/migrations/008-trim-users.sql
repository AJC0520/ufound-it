-- Fits USERS to anonymous users with a secret key, in a database created
-- before create-tables.sql did. EMAIL was never set, and USERNAME was a random
-- name nothing showed, so both go. PASSWORD_HASH holds the hash of the key,
-- so it is renamed KEY_HASH, with its index.
-- The backend reads KEY_HASH from the deploy that adds this file, so run it
-- right after that deploy. Until then, requests with a key fail.
--   sudo mysql project_2_db < backend/db-design/migrations/008-trim-users.sql
-- Running it again fails with "Can't DROP", which is harmless.
ALTER TABLE USERS
    DROP INDEX UQ_USERS_EMAIL,
    DROP COLUMN EMAIL,
    DROP INDEX UQ_USERS_USERNAME,
    DROP COLUMN USERNAME,
    RENAME COLUMN PASSWORD_HASH TO KEY_HASH,
    RENAME INDEX UQ_USERS_PASSWORD_HASH TO UQ_USERS_KEY_HASH;
