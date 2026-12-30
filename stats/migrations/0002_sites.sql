-- Two properties share this service. Everything recorded before this was the villa.
ALTER TABLE visits ADD COLUMN site TEXT NOT NULL DEFAULT 'villa';
CREATE INDEX visits_site_day ON visits(site, day);
