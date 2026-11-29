CREATE TABLE players (
  id INTEGER PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT CHECK (length(name) BETWEEN 1 AND 24)
);

CREATE TABLE boards (
  id INTEGER PRIMARY KEY,
  version INTEGER NOT NULL,
  seed INTEGER NOT NULL CHECK (seed BETWEEN 0 AND 4294967295),
  publisher INTEGER REFERENCES players(id),
  UNIQUE (version, seed)
);

INSERT INTO boards (version, seed) VALUES (1, 83471);

CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  player_id INTEGER NOT NULL REFERENCES players(id),
  board INTEGER NOT NULL REFERENCES boards(id),
  started_ms INTEGER NOT NULL,
  elapsed_ms INTEGER,
  client_ms INTEGER,
  queens TEXT,
  UNIQUE (player_id, board)
);

CREATE INDEX standings ON attempts(board, elapsed_ms, player_id)
  WHERE elapsed_ms IS NOT NULL;
