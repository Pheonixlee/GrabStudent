CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('passenger','driver','admin')),
  password_hash TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', vehicle TEXT NOT NULL DEFAULT '',
  plate TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS challenges (
  ref TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('register','recover')),
  email TEXT NOT NULL COLLATE NOCASE, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('passenger','driver')),
  phone TEXT NOT NULL DEFAULT '', vehicle TEXT NOT NULL DEFAULT '', plate TEXT NOT NULL DEFAULT '',
  code_hash TEXT, code_until INTEGER, failures INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER
);
CREATE INDEX IF NOT EXISTS challenges_pending ON challenges(used_at,created_at);
CREATE INDEX IF NOT EXISTS challenges_email ON challenges(email);
CREATE TABLE IF NOT EXISTS rides (
  id INTEGER PRIMARY KEY AUTOINCREMENT, passenger_id INTEGER NOT NULL REFERENCES users(id),
  driver_id INTEGER REFERENCES users(id), request_key TEXT NOT NULL,
  pickup TEXT NOT NULL, pickup_district TEXT NOT NULL, dropoff TEXT NOT NULL, dropoff_district TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('open','claimed','arrived','on_trip','completed','cancelled','no_show')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  CHECK (driver_id IS NULL OR driver_id<>passenger_id),
  CHECK ((status='open' AND driver_id IS NULL) OR status='cancelled' OR (status NOT IN ('open','cancelled') AND driver_id IS NOT NULL)),
  UNIQUE(passenger_id,request_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_ride_per_passenger ON rides(passenger_id)
  WHERE status IN ('open','claimed','arrived','on_trip');
CREATE UNIQUE INDEX IF NOT EXISTS one_active_ride_per_driver ON rides(driver_id)
  WHERE status IN ('claimed','arrived','on_trip');
CREATE INDEX IF NOT EXISTS rides_board ON rides(status,id DESC);
CREATE INDEX IF NOT EXISTS rides_district_board ON rides(status,pickup_district,id DESC);
CREATE INDEX IF NOT EXISTS rides_passenger_history ON rides(passenger_id,id DESC);
CREATE INDEX IF NOT EXISTS rides_driver_history ON rides(driver_id,id DESC);
CREATE TABLE IF NOT EXISTS ride_events (
  id INTEGER PRIMARY KEY, ride_id INTEGER NOT NULL REFERENCES rides(id), actor_id INTEGER NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL, status TEXT NOT NULL, action TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL, UNIQUE(ride_id,version)
);
CREATE INDEX IF NOT EXISTS events_by_ride ON ride_events(ride_id,id);
CREATE TABLE IF NOT EXISTS feedback (
  ride_id INTEGER PRIMARY KEY REFERENCES rides(id), stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS limits_expiry ON rate_limits(expires_at);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, actor_id INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL, subject TEXT NOT NULL, at INTEGER NOT NULL);
PRAGMA user_version=1;
