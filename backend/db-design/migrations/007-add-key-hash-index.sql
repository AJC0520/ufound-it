-- Adds the index that every request with a key reads: the backend finds the
-- user by the SHA-256 hash of the key. Without it, every lookup reads the
-- whole USERS table.
-- Keys made before this change were hashed with PBKDF2 and no longer match
-- any user. Those rows stay, so their sightings keep their creator, and the
-- frontend replaces the old key with a new user on the next submission.
--   sudo mysql project_2_db < backend/db-design/migrations/007-add-key-hash-index.sql
-- Running it again fails with "Duplicate key name", which is harmless.
ALTER TABLE USERS
    ADD UNIQUE INDEX UQ_USERS_PASSWORD_HASH (PASSWORD_HASH);
