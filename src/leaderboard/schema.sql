-- Bootstrap a separate D1 database for each new game.
-- Established games keep their own migrations. Publish starter boards through the game.
CREATE TABLE players (
  id INTEGER PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT CHECK (length(name) BETWEEN 1 AND 24)
);

CREATE TABLE boards (
  id INTEGER PRIMARY KEY,
  version INTEGER NOT NULL,
  -- No type affinity, so the slug '001' stays distinct from the numeric seed 1.
  -- D1 and SQLite clients may bind JavaScript integers as REAL values.
  seed NOT NULL CHECK (
    (typeof(seed) IN ('integer', 'real') AND seed BETWEEN 0 AND 4294967295 AND seed = CAST(seed AS INTEGER))
    OR (typeof(seed) = 'text' AND length(trim(seed)) > 0)
  ),
  publisher INTEGER REFERENCES players(id),
  promoted_ms INTEGER,
  UNIQUE (version, seed)
);

CREATE INDEX promoted_boards_by_player ON boards(publisher, id);

CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  player_id INTEGER NOT NULL REFERENCES players(id),
  board INTEGER NOT NULL REFERENCES boards(id),
  started_ms INTEGER NOT NULL,
  elapsed_ms INTEGER,
  client_ms INTEGER,
  proof TEXT,
  UNIQUE (player_id, board)
);

CREATE INDEX standings ON attempts(board, elapsed_ms, player_id)
  WHERE elapsed_ms IS NOT NULL;

CREATE TABLE opening_scores (
  board INTEGER PRIMARY KEY REFERENCES boards(id),
  player_id INTEGER NOT NULL REFERENCES players(id),
  elapsed_ms INTEGER NOT NULL CHECK (elapsed_ms > 0),
  proof TEXT NOT NULL,
  submitted_ms INTEGER NOT NULL
);
