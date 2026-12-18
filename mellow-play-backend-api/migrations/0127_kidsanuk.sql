-- Kidsanuk ("คิดสนุก 1 2 3 4") rhythm-game studio: challenge sets saved on the server so they follow the editor to any device.
-- Each set is one JSON document (validated by the controller); `version` is bumped on every save and is what optimistic locking compares.

CREATE TABLE IF NOT EXISTS ks_sets (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_by INTEGER,
  updated_by_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- Earlier versions of a set, so a bad edit can be undone. Saves by the same person within a couple of minutes replace each other.
CREATE TABLE IF NOT EXISTS ks_set_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  set_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  data TEXT NOT NULL,
  saved_by INTEGER,
  saved_by_name TEXT,
  saved_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ks_set_history_set ON ks_set_history (set_id, version DESC);

-- Small shared settings, e.g. the song's beat map (BPM, first-beat offset).
CREATE TABLE IF NOT EXISTS ks_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by INTEGER,
  updated_by_name TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
