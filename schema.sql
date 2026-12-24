CREATE TABLE IF NOT EXISTS admins (
  phone text PRIMARY KEY,
  first text NOT NULL,
  last text NOT NULL,
  business text NOT NULL DEFAULT '',
  slug text UNIQUE,
  schedule jsonb,
  CHECK ((slug IS NULL) = (schedule IS NULL))
);

CREATE TABLE IF NOT EXISTS booking_codes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  phone text NOT NULL,
  expires timestamptz NOT NULL DEFAULT now() + interval '5 minutes'
);

CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  role text NOT NULL CHECK (role IN ('admin','client')),
  phone text NOT NULL,
  expires timestamptz NOT NULL DEFAULT now() + interval '7 days'
);

-- Локальное время Москвы, точность до минуты.
CREATE TABLE IF NOT EXISTS bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL REFERENCES admins(slug),
  starts timestamp NOT NULL,
  phone text NOT NULL,
  first text NOT NULL,
  last text NOT NULL,
  cancelled timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS seat ON bookings(slug,starts,phone) WHERE cancelled IS NULL;
CREATE INDEX IF NOT EXISTS by_client ON bookings(phone,starts) WHERE cancelled IS NULL;

CREATE TABLE IF NOT EXISTS outbox (
  booking_id uuid PRIMARY KEY REFERENCES bookings(id),
  payload jsonb NOT NULL,
  due timestamptz NOT NULL DEFAULT now(),
  delivered timestamptz
);
CREATE INDEX IF NOT EXISTS pending ON outbox(due) WHERE delivered IS NULL;

INSERT INTO admins(phone,first,last,business,slug,schedule)
VALUES ('+79990000000','Алина','Орлова','Студия танцев Ипанема','demo',
        '{"days":[1,2,3,4,5,6,7],"times":["09:00","10:30","12:00","14:00","16:00","17:30","19:00","20:30"],"capacity":8}')
ON CONFLICT DO NOTHING;
