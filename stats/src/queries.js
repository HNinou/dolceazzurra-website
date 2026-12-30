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
    all(`SELECT w.name AS k, COUNT(DISTINCT w.visit) AS n FROM events w ${J} WHERE ${where} GROUP BY 1 ORDER BY n DESC`),
    all(`SELECT w.name AS name, w.label AS k, COUNT(DISTINCT w.visit) AS n FROM events w ${J} WHERE ${where} AND w.label <> '' GROUP BY 1, 2 ORDER BY n DESC LIMIT 100`),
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
  return { total: total[0], days, pages: pages.map((p) => ({ ...p, seconds: t[p.k] ?? null })), actions, details, sources, countries, locales, devices, browsers, systems, entries, campaigns, sites };
}

/** Visits and booking clicks per month, for the year-by-year table. `site` empty = all properties. */
export async function years(db, site) {
  const only = site ? 'WHERE v.site = ?' : '', args = site ? [site] : [];
  const [v, e] = await db.batch([
    db.prepare(`SELECT substr(v.day, 1, 7) AS m, COUNT(*) AS visits FROM visits v ${only} GROUP BY 1 ORDER BY 1`).bind(...args),
    db.prepare(`SELECT substr(w.day, 1, 7) AS m, COUNT(DISTINCT CASE WHEN w.name = 'continue-booking' THEN w.visit END) AS bookings, COUNT(DISTINCT CASE WHEN w.name IN ('whatsapp','phone','email') THEN w.visit END) AS contacts
      FROM events w ${site ? 'JOIN visits v ON v.id = w.visit' : ''} ${only} GROUP BY 1`).bind(...args),
  ]);
  const by = Object.fromEntries(e.results.map((x) => [x.m, x]));
  return v.results.map((x) => ({ m: x.m, visits: x.visits, bookings: by[x.m]?.bookings || 0, contacts: by[x.m]?.contacts || 0 }));
}

const TABLES = {
  visits: ['id', 'id, site, day, start, last, entry, locale, lang, country, device, browser, os, source, campaign'],
  views: ['id', 'id, visit, day, ts, page, locale, seconds, scroll'],
  events: ['id', 'id, visit, day, ts, page, name, label'],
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
