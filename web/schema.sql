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

-- One durable inbox for all gateway replicas. No session cookies or provider secrets.
CREATE TABLE IF NOT EXISTS agent_runs (
  id uuid PRIMARY KEY,
  owner uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  session_hash text NOT NULL,
  payload jsonb NOT NULL,
  carrier jsonb NOT NULL,
  state text NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued','running','retry','done','failed','cancelled')),
  attempt integer NOT NULL DEFAULT 0,
  available timestamptz NOT NULL DEFAULT now(),
  created timestamptz NOT NULL DEFAULT now(),
  result uuid REFERENCES trips ON DELETE CASCADE,
  error text
);
CREATE INDEX IF NOT EXISTS runnable ON agent_runs(available,created)
  WHERE state IN ('queued','retry','running');
CREATE INDEX IF NOT EXISTS runs_by_owner ON agent_runs(owner,created DESC);

-- Free community walks. A seat number is unique inside one departure.
CREATE TABLE IF NOT EXISTS departures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  city text NOT NULL,
  title text NOT NULL,
  starts timestamptz NOT NULL,
  capacity smallint NOT NULL CHECK(capacity BETWEEN 1 AND 48),
  UNIQUE(city,starts)
);
CREATE TABLE IF NOT EXISTS bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  departure uuid NOT NULL REFERENCES departures,
  owner uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  request_key uuid NOT NULL,
  requested smallint,
  seat smallint NOT NULL CHECK(seat BETWEEN 1 AND 48),
  state text NOT NULL CHECK(state IN ('held','confirmed','expired','cancelled')),
  expires timestamptz NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner,departure,request_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS seat_once ON bookings(departure,seat)
  WHERE state IN ('held','confirmed');
CREATE UNIQUE INDEX IF NOT EXISTS traveler_once ON bookings(departure,owner)
  WHERE state IN ('held','confirmed');
CREATE INDEX IF NOT EXISTS upcoming_departures ON departures(starts);
CREATE INDEX IF NOT EXISTS traveler_bookings ON bookings(owner,created DESC);

-- QIDs link to CC0 Wikidata records. Screenings are separate, local inventory.
CREATE TABLE IF NOT EXISTS films (
  qid text PRIMARY KEY CHECK(qid ~ '^Q[0-9]+$'),
  title text NOT NULL, year smallint NOT NULL, minutes smallint NOT NULL CHECK(minutes>0),
  language text NOT NULL, genre text NOT NULL
);
ALTER TABLE departures ADD COLUMN IF NOT EXISTS film text REFERENCES films;
ALTER TABLE departures ADD COLUMN IF NOT EXISTS paise integer NOT NULL DEFAULT 0 CHECK(paise>=0);
ALTER TABLE departures ADD COLUMN IF NOT EXISTS auditorium smallint;
CREATE INDEX IF NOT EXISTS screening ON departures(city,starts,film) WHERE film IS NOT NULL;
CREATE TABLE IF NOT EXISTS ticket_payments (
  id uuid PRIMARY KEY REFERENCES bookings ON DELETE CASCADE,
  provider text NOT NULL CHECK(provider IN ('sandbox','razorpay')),
  paise integer NOT NULL CHECK(paise>0),
  status text NOT NULL CHECK(status IN ('creating','pending','paid','expired','cancelled','review')),
  link_id text UNIQUE, checkout_url text,
  created timestamptz NOT NULL DEFAULT now(),
  updated timestamptz NOT NULL DEFAULT now()
);

-- Triploom's own simulated inventory. No provider seat or payment identifiers.
CREATE TABLE IF NOT EXISTS studio_seats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  screening text NOT NULL,
  seat smallint NOT NULL CHECK (seat BETWEEN 1 AND 36),
  owner uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  title text NOT NULL, venue text NOT NULL, starts timestamptz NOT NULL,
  paise int NOT NULL CHECK (paise > 0),
  expires timestamptz NOT NULL,
  confirmed boolean NOT NULL DEFAULT false,
  UNIQUE(screening,seat)
);
CREATE INDEX IF NOT EXISTS studio_owner ON studio_seats(owner,starts DESC);

-- V5 identities never attach to an unverified legacy username.
ALTER TABLE users ADD COLUMN IF NOT EXISTS verified_email text UNIQUE;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS via_email boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS login_codes (
  id uuid PRIMARY KEY, email text NOT NULL UNIQUE, proof text NOT NULL,
  attempts smallint NOT NULL DEFAULT 0, expires timestamptz NOT NULL
);

-- A hold may expire or be released before its payment settles. Keep the
-- immutable order snapshot even after a different owner takes that seat.
CREATE TABLE IF NOT EXISTS checkout_orders (
  id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES users, kind text NOT NULL CHECK(kind IN ('cinema','guide')),
  paise integer NOT NULL CHECK(paise>0), description text NOT NULL,
  state text NOT NULL CHECK(state IN ('creating','pending','paid','review','refunded')),
  gateway_id text UNIQUE, payment_id text UNIQUE, created timestamptz DEFAULT now(),
  updated timestamptz DEFAULT now(),
  CHECK(state<>'paid' OR (gateway_id IS NOT NULL AND payment_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS checkout_owner ON checkout_orders(owner,created DESC);
CREATE TABLE IF NOT EXISTS checkout_events (
  event_id text PRIMARY KEY, kind text NOT NULL, received timestamptz DEFAULT now()
);

-- A confirmed test order owns a single delivery job per channel. Replaying a
-- webhook never requeues mail. A deliberate resend creates a new dispatch ID.
ALTER TABLE studio_seats ADD COLUMN IF NOT EXISTS poster text;
ALTER TABLE studio_seats ADD COLUMN IF NOT EXISTS show_format text;
ALTER TABLE checkout_orders ADD COLUMN IF NOT EXISTS whatsapp_target text;
CREATE TABLE IF NOT EXISTS ticket_dispatch (
  order_id uuid REFERENCES checkout_orders(id),
  channel text CHECK(channel IN ('email','whatsapp')),
  dispatch_id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  target_hash text NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','accepted','failed','cancelled')),
  attempts int NOT NULL DEFAULT 0,
  requested timestamptz NOT NULL DEFAULT now(),
  available timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(order_id,channel)
);
CREATE INDEX IF NOT EXISTS dispatch_due ON ticket_dispatch(available) WHERE state IN ('queued','sending');

-- V6 keeps contiguous seats on one order. Existing holds are single seats.
ALTER TABLE studio_seats ADD COLUMN IF NOT EXISTS seat_count smallint NOT NULL DEFAULT 1
  CHECK (seat_count BETWEEN 1 AND 6 AND (seat-1)%6+seat_count<=6);
ALTER TABLE studio_seats ADD COLUMN IF NOT EXISTS film_id text;
CREATE INDEX IF NOT EXISTS by_film_customer ON studio_seats(film_id,owner) WHERE confirmed;
CREATE TABLE IF NOT EXISTS movie_reviews (
  film_id text NOT NULL, author uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  score smallint NOT NULL CHECK(score BETWEEN 1 AND 10), headline varchar(90) NOT NULL,
  body varchar(2400) NOT NULL, spoiler boolean NOT NULL,
  created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(film_id,author)
);
CREATE INDEX IF NOT EXISTS review_feed ON movie_reviews(film_id,updated DESC);
