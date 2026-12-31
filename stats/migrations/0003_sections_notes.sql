-- Which parts of a page were on screen, and for how long. One row per page opened and part.
CREATE TABLE sections (
  id INTEGER PRIMARY KEY,
  view TEXT NOT NULL,
  visit INTEGER NOT NULL,
  day TEXT NOT NULL,
  page TEXT NOT NULL,
  part TEXT NOT NULL,           -- short English key, the same in every language ("reviews")
  pos INTEGER NOT NULL,         -- place on the page, counted from the top
  seconds INTEGER NOT NULL,     -- active seconds during which this part filled most of the screen
  UNIQUE (view, part)
);
CREATE INDEX sections_visit ON sections(visit);

-- The owner's own log of changes to the websites.
CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  site TEXT NOT NULL,           -- '' = every property
  text TEXT NOT NULL
);
