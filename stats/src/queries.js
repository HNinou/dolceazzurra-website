// Everything the dashboard asks for. Values always go in as bound parameters.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILTERS = { site: 'v.site', country: 'v.country', device: 'v.device', source: 'v.source', locale: 'v.locale', campaign: 'v.campaign', browser: 'v.browser', os: 'v.os', entry: 'v.entry' };

function scope(q) {
  const from = q.get('from'), to = q.get('to');
  if (!DAY.test(from || '') || !DAY.test(to || '')) throw new Error('dates');
  const sql = ['v.day BETWEEN ? AND ?'], args = [from, to];
  for (const [k, col] of Object.entries(FILTERS)) if (q.has(k)) { sql.push(`${col} = ?`); args.push(q.get(k)); }
  if (q.has('page')) { sql.push('EXISTS (SELECT 1 FROM views x WHERE x.visit = v.id AND x.page = ?)'); args.push(q.get('page')); }
  if (q.has('action')) { sql.push('EXISTS (SELECT 1 FROM events x WHERE x.visit = v.id AND x.name = ?)'); args.push(q.get('action')); }
  return { where: sql.join(' AND '), args };
}

export async function stats(db, q) {
  const { where, args } = scope(q);
  const all = (sql) => db.prepare(sql).bind(...args);
  const by = (col) => all(`SELECT ${col} AS k, COUNT(*) AS n FROM visits v WHERE ${where} GROUP BY 1 ORDER BY n DESC, k LIMIT 60`);
  const J = 'JOIN visits v ON v.id = w.visit';
  const r = await db.batch([
    // totals: a "short" visit is one page, under 10 seconds, with nothing clicked
    all(`SELECT COUNT(*) AS visits, COUNT(DISTINCT visitor) AS visitors, COALESCE(SUM(p), 0) AS views, AVG(s) AS seconds,
           COALESCE(SUM(p = 1 AND COALESCE(s, 0) < 10 AND e = 0), 0) AS short
         FROM (SELECT v.id, v.visitor,
             (SELECT COUNT(*) FROM views w WHERE w.visit = v.id) AS p,
             (SELECT SUM(w.seconds) FROM views w WHERE w.visit = v.id) AS s,
             (SELECT COUNT(*) FROM events w WHERE w.visit = v.id AND w.name <> 'calendar-seen') AS e
           FROM visits v WHERE ${where})`),
    all(`SELECT v.day AS k, COUNT(*) AS n FROM visits v WHERE ${where} GROUP BY 1 ORDER BY 1`),
    all(`SELECT w.page AS k, COUNT(*) AS views, COUNT(DISTINCT w.visit) AS n, AVG(w.scroll) AS scroll FROM views w ${J} WHERE ${where} GROUP BY 1 ORDER BY n DESC`),
    // typical time = median, so that one tab left open does not distort it
    all(`SELECT k, AVG(s) AS seconds FROM (SELECT w.page AS k, w.seconds AS s, ROW_NUMBER() OVER (PARTITION BY w.page ORDER BY w.seconds) AS i, COUNT(*) OVER (PARTITION BY w.page) AS c
         FROM views w ${J} WHERE ${where} AND w.seconds IS NOT NULL) WHERE i IN ((c + 1) / 2, (c + 2) / 2) GROUP BY k`),
    all(`SELECT w.name AS k, COUNT(DISTINCT w.visit) AS n FROM events w ${J} WHERE ${where} AND w.name <> 'inside' GROUP BY 1 ORDER BY n DESC`),
    all(`SELECT w.name AS name, w.label AS k, COUNT(DISTINCT w.visit) AS n FROM events w ${J} WHERE ${where} AND w.label <> '' AND w.name <> 'inside' GROUP BY 1, 2 ORDER BY n DESC LIMIT 100`),
    by('v.source'), by('v.country'), by('v.locale'), by('v.device'), by('v.browser'), by('v.os'), by('v.entry'),
    all(`SELECT v.campaign AS k, COUNT(*) AS n FROM visits v WHERE ${where} AND v.campaign <> '' GROUP BY 1 ORDER BY n DESC LIMIT 60`),
    // the properties next to each other
    all(`SELECT k, COUNT(*) AS n, SUM(c) AS calendar, SUM(b) AS booking FROM (SELECT v.site AS k,
             EXISTS (SELECT 1 FROM events x WHERE x.visit = v.id AND x.name = 'calendar-used') AS c,
             EXISTS (SELECT 1 FROM events x WHERE x.visit = v.id AND x.name = 'continue-booking') AS b
           FROM visits v WHERE ${where}) GROUP BY 1`),
  ]);
  const [total, days, pages, times, actions, details, sources, countries, locales, devices, browsers, systems, entries, campaigns, sites] = r.map((x) => x.results);
  const t = Object.fromEntries(times.map((x) => [x.k, x.seconds]));
  return { total: total[0], days, pages: pages.map((p) => ({ ...p, seconds: t[p.k] ?? null })), actions, details, sources, countries, locales, devices, browsers, systems, entries, campaigns, sites, inside: q.has('site') ? await inside(all, where) : null };
}

/** What happens inside the pages of one property: parts reached, where people go next, and which pages come before a booking. */
async function inside(all, where) {
  const J = 'JOIN visits v ON v.id = w.visit';
  const r = await Promise.all([
    all(`SELECT w.page, COUNT(DISTINCT w.visit) AS n FROM sections w ${J} WHERE ${where} GROUP BY 1`),
    // the place on the page comes from the newest visit, so the list follows the page as it is now
    all(`SELECT w.page, w.part AS k, w.pos, MAX(w.id) AS newest, COUNT(DISTINCT w.visit) AS n FROM sections w ${J} WHERE ${where} GROUP BY 1, 2 ORDER BY 1, w.pos`),
    all(`SELECT page, k, AVG(s) AS seconds FROM (SELECT w.page, w.part AS k, w.seconds AS s, ROW_NUMBER() OVER (PARTITION BY w.page, w.part ORDER BY w.seconds) AS i, COUNT(*) OVER (PARTITION BY w.page, w.part) AS c
         FROM sections w ${J} WHERE ${where}) WHERE i IN ((c + 1) / 2, (c + 2) / 2) GROUP BY 1, 2`),
    // the same page twice in a row (another language, a reload) counts as one
    all(`WITH a AS (SELECT w.id, w.visit, w.page, w.ts, LAG(w.page) OVER (PARTITION BY w.visit ORDER BY w.ts, w.id) AS prev FROM views w ${J} WHERE ${where}),
           b AS (SELECT *, LEAD(page) OVER (PARTITION BY visit ORDER BY ts, id) AS nxt FROM a WHERE prev IS NULL OR prev <> page)
         SELECT page, COALESCE(nxt, CASE WHEN EXISTS (SELECT 1 FROM events x WHERE x.visit = b.visit AND x.page = b.page AND x.name = 'continue-booking' AND x.ts >= b.ts) THEN '>booking' ELSE '>left' END) AS k, COUNT(*) AS n
         FROM b GROUP BY 1, 2 ORDER BY n DESC, k`),
    all(`SELECT w.page, w.label AS k, COUNT(DISTINCT w.visit) AS n FROM events w ${J} WHERE ${where} AND w.name = 'inside' GROUP BY 1, 2 ORDER BY n DESC, k LIMIT 300`),
    // pages opened before the first click on "Continue to booking", next to the pages opened in all other visits
    all(`SELECT page AS k, COUNT(DISTINCT CASE WHEN t IS NOT NULL AND ts <= t THEN visit END) AS booked, COUNT(DISTINCT CASE WHEN t IS NULL THEN visit END) AS other
         FROM (SELECT w.visit, w.page, w.ts, (SELECT MIN(x.ts) FROM events x WHERE x.visit = w.visit AND x.name = 'continue-booking') AS t FROM views w ${J} WHERE ${where})
         GROUP BY 1`),
  ].map((x) => x.all()));
  const [seen, parts, times, next, links, before] = r.map((x) => x.results);
  const t = Object.fromEntries(times.map((x) => [`${x.page}|${x.k}`, x.seconds]));
  return { seen: Object.fromEntries(seen.map((x) => [x.page, x.n])), parts: parts.map(({ page, k, n }) => ({ page, k, n, seconds: t[`${page}|${k}`] })), next, links, before };
}

export const listNotes = async (db) => (await db.prepare('SELECT id, day, site, text FROM notes ORDER BY day DESC, id DESC LIMIT 500').all()).results;
export const addNote = (db, day, site, text) => db.prepare('INSERT INTO notes (day, site, text) VALUES (?, ?, ?)').bind(day, site, text).run();
export const removeNote = (db, id) => db.prepare('DELETE FROM notes WHERE id = ?').bind(id).run();

/** Visits and booking clicks per month, for the year-by-year table, and the first day counted. `site` empty = all properties. */
export async function years(db, site) {
  const only = site ? 'WHERE v.site = ?' : '', args = site ? [site] : [];
  const [v, e, f] = await db.batch([
    db.prepare(`SELECT substr(v.day, 1, 7) AS m, COUNT(*) AS visits FROM visits v ${only} GROUP BY 1 ORDER BY 1`).bind(...args),
    db.prepare(`SELECT substr(w.day, 1, 7) AS m, COUNT(DISTINCT CASE WHEN w.name = 'continue-booking' THEN w.visit END) AS bookings, COUNT(DISTINCT CASE WHEN w.name IN ('whatsapp','phone','email') THEN w.visit END) AS contacts
      FROM events w ${site ? 'JOIN visits v ON v.id = w.visit' : ''} ${only} GROUP BY 1`).bind(...args),
    db.prepare(`SELECT MIN(v.day) AS first FROM visits v ${only}`).bind(...args),
  ]);
  const by = Object.fromEntries(e.results.map((x) => [x.m, x]));
  return { first: f.results[0].first, months: v.results.map((x) => ({ m: x.m, visits: x.visits, bookings: by[x.m]?.bookings || 0, contacts: by[x.m]?.contacts || 0 })) };
}

const TABLES = {
  visits: ['id', 'id, site, day, start, last, entry, locale, lang, country, device, browser, os, source, campaign'],
  views: ['id', 'id, visit, day, ts, page, locale, seconds, scroll'],
  events: ['id', 'id, visit, day, ts, page, name, label'],
  sections: ['id', 'id, view, visit, day, page, part, pos, seconds'],
  notes: ['id', 'id, day, site, text'],
};
const CHUNK = 5000;
/** Rows for the backup file, 5,000 at a time. */
export async function exportRows(db, table, after) {
  if (!Object.hasOwn(TABLES, table)) return null;
  const [key, cols] = TABLES[table];
  const start = table === 'views' ? after : Number(after) || 0;
  const { results } = await db.prepare(`SELECT ${cols} FROM ${table} WHERE ${key} > ? ORDER BY ${key} LIMIT ${CHUNK}`).bind(start).all();
  return { rows: results, next: results.length === CHUNK ? results.at(-1)[key] : null };
}
