CREATE TABLE IF NOT EXISTS players (
  id uuid PRIMARY KEY, email text UNIQUE NOT NULL, password text NOT NULL, pass_until timestamptz
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY, player_id uuid NOT NULL REFERENCES players(id),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS wallet_entries (
  id text PRIMARY KEY, player_id uuid NOT NULL REFERENCES players(id),
  kind text NOT NULL, delta integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payments (
  reference text PRIMARY KEY, player_id uuid NOT NULL REFERENCES players(id),
  kind text NOT NULL CHECK (kind IN ('deposit','pass','withdrawal')),
  amount integer NOT NULL CHECK (amount > 0), status text NOT NULL DEFAULT 'pending',
  mode text NOT NULL CHECK (mode IN ('test','live')), recipient text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE wallet_entries ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'test';
CREATE INDEX IF NOT EXISTS wallet_player_mode ON wallet_entries (player_id, mode);
CREATE INDEX IF NOT EXISTS payments_player_recent ON payments (player_id, created_at DESC);
ALTER TABLE players ADD COLUMN IF NOT EXISTS live_pass_until timestamptz;

CREATE TABLE IF NOT EXISTS matches (
  id uuid PRIMARY KEY, mode text NOT NULL CHECK (mode IN ('test','live')),
  stake integer NOT NULL CHECK (stake >= 0),
  home uuid NOT NULL REFERENCES players(id), away uuid REFERENCES players(id),
  status text NOT NULL DEFAULT 'waiting', winner text,
  picks jsonb NOT NULL DEFAULT '{}', kicks jsonb NOT NULL DEFAULT '[]'
);
