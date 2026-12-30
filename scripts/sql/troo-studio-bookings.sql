-- Explicit, additive migration. Run only against the intended environment.
-- A unique slot serializes reservations for each shared studio.
CREATE TABLE IF NOT EXISTS troo_studio_bookings (
 id CHAR(36) NOT NULL PRIMARY KEY,
 studio VARCHAR(16) NOT NULL,
 start_ms BIGINT NOT NULL,
 user_id BIGINT NOT NULL,
 day_utc INT NOT NULL,
 brief_json JSON NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY studio_time (studio,start_ms),
 UNIQUE KEY member_studio_day (studio,user_id,day_utc),
 KEY owner_time (user_id,start_ms)
);
