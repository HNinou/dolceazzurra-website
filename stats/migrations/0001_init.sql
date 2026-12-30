-- One row per visit. "visitor" is a code that changes every day and cannot be turned back into an IP address.
CREATE TABLE visits (
  id INTEGER PRIMARY KEY,
  visitor TEXT NOT NULL,
  day TEXT NOT NULL,            -- YYYY-MM-DD, villa time
  start INTEGER NOT NULL,       -- ms
  last INTEGER NOT NULL,        -- ms
  entry TEXT NOT NULL,          -- page name of the first page
  locale TEXT NOT NULL,         -- language of the first page
  lang TEXT NOT NULL,           -- language of the visitor's browser
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  browser TEXT NOT NULL,
  os TEXT NOT NULL,
  source TEXT NOT NULL,
  campaign TEXT NOT NULL DEFAULT ''
);
CREATE INDEX visits_day ON visits(day);
CREATE INDEX visits_visitor ON visits(visitor, last);

-- One row per page opened. "seconds" counts active reading time only.
CREATE TABLE views (
  id TEXT PRIMARY KEY,
  visit INTEGER NOT NULL,
  day TEXT NOT NULL,
  ts INTEGER NOT NULL,
  page TEXT NOT NULL,
  locale TEXT NOT NULL,
  seconds INTEGER,
  scroll INTEGER
) WITHOUT ROWID;
CREATE INDEX views_day ON views(day);
CREATE INDEX views_visit ON views(visit);

-- Clicks and other things people do. At most one row per page opened, action and detail.
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  view TEXT NOT NULL,
  visit INTEGER NOT NULL,
  day TEXT NOT NULL,
  ts INTEGER NOT NULL,
  page TEXT NOT NULL,
  name TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  UNIQUE (view, name, label)
);
CREATE INDEX events_day ON events(day);
CREATE INDEX events_visit ON events(visit);

-- The random key of the day. Older ones are deleted.
CREATE TABLE salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL);
-- Failed dashboard logins, kept for 15 minutes.
CREATE TABLE logins (ts INTEGER NOT NULL);
