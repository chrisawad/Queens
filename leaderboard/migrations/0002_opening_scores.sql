CREATE TABLE opening_scores (
  board INTEGER PRIMARY KEY REFERENCES boards(id),
  player_id INTEGER NOT NULL REFERENCES players(id),
  elapsed_ms INTEGER NOT NULL CHECK (elapsed_ms > 0),
  queens TEXT NOT NULL,
  submitted_ms INTEGER NOT NULL
);
