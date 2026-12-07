CREATE TABLE IF NOT EXISTS ride_claims (
  ride_id INTEGER NOT NULL REFERENCES rides(id),
  driver_id INTEGER NOT NULL REFERENCES users(id),
  first_claimed_at INTEGER NOT NULL,
  PRIMARY KEY(ride_id,driver_id)
);
INSERT OR IGNORE INTO ride_claims(ride_id,driver_id,first_claimed_at)
SELECT ride_id,actor_id,MIN(at) FROM ride_events WHERE action='claim' GROUP BY ride_id,actor_id;
PRAGMA user_version=2;
