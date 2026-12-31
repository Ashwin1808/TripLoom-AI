CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  recovery_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  owner uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires);
CREATE TABLE IF NOT EXISTS trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1,
  plan jsonb NOT NULL,
  updated timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trips_by_user ON trips(owner, updated DESC);
CREATE TABLE IF NOT EXISTS messages (
  trip_id uuid NOT NULL REFERENCES trips ON DELETE CASCADE,
  revision integer NOT NULL,
  question text NOT NULL,
  answer text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, revision)
);
CREATE TABLE IF NOT EXISTS limits (
  key text PRIMARY KEY,
  hits integer NOT NULL,
  expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS limits_expires ON limits(expires);

CREATE TABLE IF NOT EXISTS guides (
  sku text PRIMARY KEY, title text NOT NULL, paise integer NOT NULL CHECK(paise>0),
  stops jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS guide_passages (
  sku text REFERENCES guides, ordinal int, passage text NOT NULL,
  terms tsvector GENERATED ALWAYS AS (to_tsvector('english',passage)) STORED,
  PRIMARY KEY (sku,ordinal)
);
CREATE INDEX IF NOT EXISTS guide_search ON guide_passages USING gin(terms);
CREATE TABLE IF NOT EXISTS checkout_codes (
  id uuid PRIMARY KEY, owner uuid UNIQUE NOT NULL REFERENCES users ON DELETE CASCADE,
  sku text NOT NULL REFERENCES guides, proof text NOT NULL, attempts int DEFAULT 0,
  expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS purchases (
  id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  sku text NOT NULL REFERENCES guides, paise int NOT NULL CHECK(paise>0),
  provider text NOT NULL CHECK(provider IN ('sandbox','razorpay')),
  status text NOT NULL CHECK(status IN ('creating','pending','paid','expired','cancelled')),
  link_id text UNIQUE, checkout_url text, created timestamptz DEFAULT now(), paid_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS single_entitlement ON purchases(owner,sku,provider)
 WHERE status IN ('creating','pending','paid');
CREATE INDEX IF NOT EXISTS purchase_history ON purchases(owner,created DESC);
