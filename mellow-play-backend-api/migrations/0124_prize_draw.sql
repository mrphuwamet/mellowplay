-- Prize draw ("gacha") game. Theme-agnostic by design: an event picks a
-- visual theme by key, and categories are whatever staff want to call them
-- (age bands, tiers, groups).
--
-- Named draw_* rather than Campaign/Session: the CRM already has
-- CampaignManagement and SessionManagement and they mean something else.

CREATE TABLE draw_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  -- Which visual theme the player app renders. Only 'christmas' ships today.
  theme_key TEXT NOT NULL DEFAULT 'christmas',
  -- Free-form per-theme overrides (titles, colours). Never holds prize data.
  theme_config TEXT,
  -- The secret in the player link. short_code is the readable form of the same.
  token TEXT NOT NULL UNIQUE,
  short_code TEXT UNIQUE,
  -- Empty string = no PIN (same convention as Invite_Access_Links).
  pin_hash TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed')),
  expires_at DATETIME,
  created_by_crm_user_id INTEGER REFERENCES CRM_Users(id),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE draw_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES draw_events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_draw_categories_event ON draw_categories(event_id);

CREATE TABLE draw_prizes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES draw_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  image_url TEXT,
  -- The database refuses to go below zero even if application code is wrong.
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  stock_initial INTEGER NOT NULL DEFAULT 0,
  -- A relative weight, not a percentage: the effective chance is
  -- weight / sum(weights of prizes still in stock), so a sold-out prize
  -- never skews the rest.
  weight REAL NOT NULL DEFAULT 1 CHECK (weight >= 0),
  effect_tier TEXT NOT NULL DEFAULT 'STANDARD' CHECK (effect_tier IN ('STANDARD', 'SPECIAL')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_draw_prizes_category ON draw_prizes(category_id);

CREATE TABLE draw_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES draw_events(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES draw_categories(id) ON DELETE SET NULL,
  prize_id INTEGER REFERENCES draw_prizes(id) ON DELETE SET NULL,
  -- Snapshots, so the history still reads correctly after staff rename or
  -- delete a prize or category.
  category_name TEXT NOT NULL,
  prize_name TEXT NOT NULL,
  prize_image_url TEXT,
  prize_description TEXT,
  effect_tier TEXT NOT NULL,
  nickname TEXT,
  -- Client-generated per draw. A retry after a dropped connection carries the
  -- same key and gets the same prize back instead of a second deduction.
  idempotency_key TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX idx_draw_logs_idem ON draw_logs(event_id, idempotency_key);
CREATE INDEX idx_draw_logs_event ON draw_logs(event_id, id DESC);
