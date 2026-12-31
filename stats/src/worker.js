// Visitor statistics: receives visits from our websites (/c) and shows them on a private dashboard (/).
import DASHBOARD from './dashboard.html';
import { browser, clean, device, EVENTS, int, isBot, os, pageOf, partsOf, source } from './classify.js';
import { stats, years, exportRows, listNotes, addNote, removeNote } from './queries.js';
import { SITES, siteOf } from './sites.js';

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const HALF_HOUR = 30 * 60e3;
const SESSION_DAYS = 90;

/** Date in villa time, as YYYY-MM-DD. */
export const dayOf = (ts, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ts);

const HEADERS = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin',
  'x-robots-tag': 'noindex, nofollow', 'strict-transport-security': 'max-age=31536000',
};
const reply = (body, status = 200, extra = {}) => new Response(body, { status, headers: { ...HEADERS, ...extra } });
const json = (o, status = 200) => reply(JSON.stringify(o), status, { 'content-type': 'application/json; charset=utf-8' });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/c') return await collect(req, env, ctx);
      if (url.pathname === '/robots.txt') return reply('User-agent: *\nDisallow: /\n', 200, { 'content-type': 'text/plain' });
      if (url.pathname === '/login' && req.method === 'POST') return await login(req, env, url);
      if (url.pathname === '/logout' && req.method === 'POST') return reply(null, 303, { location: '/', 'set-cookie': cookie('', 0, url) });
      const ok = await signedIn(req, env);
      if (url.pathname === '/') return page(ok, env, url.searchParams.get('e'));
      if (!ok) return json({ error: 'signed out' }, 401);
      if (url.pathname === '/api/notes' && req.method === 'POST') return await changeNotes(req, env, url);
      if (req.method !== 'GET') return json({ error: 'method' }, 405);
      const q = url.searchParams;
      if (url.pathname === '/api/stats') return json(await stats(env.DB, q));
      if (url.pathname === '/api/years') return json({ today: dayOf(Date.now(), env.TIME_ZONE), ...(await years(env.DB, q.get('site'))) });
      if (url.pathname === '/api/notes') return json(await listNotes(env.DB));
      if (url.pathname === '/api/export') {
        const table = q.get('table');
        const csv = await exportRows(env.DB, table, q.get('after') || '');
        return csv === null ? json({ error: 'table' }, 400) : json(csv);
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: 'server' }, 500);
    }
  },
  async scheduled(_event, env) {
    const today = dayOf(Date.now(), env.TIME_ZONE);
    await env.DB.prepare('DELETE FROM salts WHERE day <> ?').bind(today).run();
  },
};

// ---------- receiving ----------
async function collect(req, env, ctx) {
  const origin = req.headers.get('origin') || '';
  const site = siteOf(origin, env.DEV_ORIGINS);
  const done = (status) => reply(null, status, site ? { 'access-control-allow-origin': origin, vary: 'origin' } : {});
  if (req.method !== 'POST') return done(405);
  if (!site) return done(403);
  const raw = await req.text();
  if (raw.length > 2000) return done(413);
  let m; try { m = JSON.parse(raw); } catch { return done(400); }
  if (!m || typeof m !== 'object' || !/^[a-z0-9]{16,32}$/.test(m.id || '')) return done(400);
  const ua = req.headers.get('user-agent') || '';
  if (isBot(ua)) return done(204);

  if (m.t !== 'v' && m.t !== 'p' && !(m.t === 'e' && EVENTS.includes(m.n))) return done(400);
  // keep going even if the visitor's page closes in the meantime
  const work = save(m, req, env, ua, site); ctx.waitUntil(work); await work;
  return done(204);
}

/** Signals travel separately, so a click can arrive just before the page it belongs to. Wait briefly for the page. */
async function pageKnown(db, id) {
  for (const wait of [0, 300, 900, 2000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    if (await db.prepare('SELECT 1 AS x FROM views WHERE id = ?').bind(id).first('x')) return true;
  }
  return false;
}

async function save(m, req, env, ua, site) {
  if (m.t === 'v') return addView(m, req, env, ua, site);
  if (!(await pageKnown(env.DB, m.id))) return;
  const since = Date.now() - 864e5;
  if (m.t === 'p') await env.DB.batch([
    env.DB.prepare('UPDATE views SET seconds = MAX(COALESCE(seconds, 0), ?), scroll = MAX(COALESCE(scroll, 0), ?) WHERE id = ? AND ts > ?')
      .bind(int(m.s, 0, 3600), int(m.d, 0, 100), m.id, since),
    ...partsOf(m.b).map(([part, pos, s]) => env.DB.prepare(`INSERT INTO sections (view, visit, day, page, part, pos, seconds)
      SELECT id, visit, day, page, ?, ?, ? FROM views WHERE id = ? AND ts > ? AND (SELECT COUNT(*) FROM sections WHERE view = ? AND part <> ?) < 30
      ON CONFLICT (view, part) DO UPDATE SET seconds = MAX(seconds, excluded.seconds)`).bind(part, pos, s, m.id, since, m.id, part)),
  ]);
  else await env.DB.prepare(`INSERT OR IGNORE INTO events (view, visit, day, ts, page, name, label)
      SELECT id, visit, day, ?, page, ?, ? FROM views WHERE id = ? AND ts > ? AND (SELECT COUNT(*) FROM events WHERE view = ?) < 40`)
    .bind(Date.now(), m.n, m.n === 'inside' ? `${clean(m.v, 40)}|${pageOf(m.to, SITES[site]).page}` : clean(m.v, 80), m.id, since, m.id).run();
}

async function addView(m, req, env, ua, site) {
  const now = Date.now();
  const day = dayOf(now, env.TIME_ZONE);
  // the site is part of the code, so nobody can be followed from one property's website to the other's
  const visitor = await dailyCode(env.DB, day, `${site}|${req.headers.get('cf-connecting-ip') || ''}|${ua}`);
  const { locale, page } = pageOf(m.p, SITES[site]);
  let visit = await env.DB.prepare('SELECT id FROM visits WHERE visitor = ? AND last > ? ORDER BY last DESC LIMIT 1').bind(visitor, now - HALF_HOUR).first('id');
  if (visit) await env.DB.prepare('UPDATE visits SET last = ? WHERE id = ?').bind(now, visit).run();
  else {
    const country = req.cf?.country || req.headers.get('cf-ipcountry') || '';
    visit = await env.DB.prepare(`INSERT INTO visits (site, visitor, day, start, last, entry, locale, lang, country, device, browser, os, source, campaign)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`)
      .bind(site, visitor, day, now, now, page, locale, clean(m.l, 2).toLowerCase() || '?', /^[A-Z]{2}$/.test(country) ? country : '?',
        device(ua, Number(m.w) || 0), browser(ua), os(ua), source(m.r, m.us, SITES[site].host), clean(m.uc, 60)).first('id');
  }
  await env.DB.prepare('INSERT OR IGNORE INTO views (id, visit, day, ts, page, locale) VALUES (?,?,?,?,?,?)').bind(m.id, visit, day, now, page, locale).run();
}

/** A code for "same device, same day". The random key behind it is deleted the next day, so it cannot be reversed. */
async function dailyCode(db, day, what) {
  let salt = await db.prepare('SELECT salt FROM salts WHERE day = ?').bind(day).first('salt');
  if (!salt) {
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO salts (day, salt) VALUES (?, ?)').bind(day, hex(crypto.getRandomValues(new Uint8Array(32)))),
      db.prepare('DELETE FROM salts WHERE day <> ?').bind(day),
    ]);
    salt = await db.prepare('SELECT salt FROM salts WHERE day = ?').bind(day).first('salt');
  }
  const key = await crypto.subtle.importKey('raw', enc.encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(what))).slice(0, 20);
}

// ---------- the owner's log of changes ----------
async function changeNotes(req, env, url) {
  if (req.headers.get('origin') !== url.origin) return json({ error: 'origin' }, 403);
  const raw = await req.text();
  let m; try { m = raw.length < 2000 && JSON.parse(raw); } catch { /* refused below */ }
  if (Number.isInteger(m?.remove)) await removeNote(env.DB, m.remove);
  else {
    const text = clean(m?.text, 200), day = String(m?.day || ''), real = /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
    if (!text || !real || day > dayOf(Date.now(), env.TIME_ZONE) || !(m.site === '' || Object.hasOwn(SITES, m.site))) return json({ error: 'note' }, 400);
    await addNote(env.DB, day, m.site, text);
  }
  return json(await listNotes(env.DB));
}

// ---------- signing in ----------
async function sign(env, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(`villa-stats|${env.PASSWORD}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const ready = (env) => typeof env.PASSWORD === 'string' && env.PASSWORD.length >= 10;
const cookie = (v, age, url) => `stats=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${url.protocol === 'https:' ? '; Secure' : ''}`;

async function signedIn(req, env) {
  if (!ready(env)) return false;
  const [, until, sig] = (req.headers.get('cookie') || '').match(/(?:^|;\s*)stats=(\d+)\.([0-9a-f]{64})/) || [];
  return !!until && Number(until) > Date.now() && same(sig, await sign(env, until));
}
async function login(req, env, url) {
  const back = (e) => reply(null, 303, { location: `/?e=${e}` });
  const origin = req.headers.get('origin');
  if (origin && origin !== url.origin) return back('no');
  if (!ready(env)) return back('setup');
  const since = Date.now() - 15 * 60e3;
  const failed = await env.DB.prepare('SELECT COUNT(*) AS n FROM logins WHERE ts > ?').bind(since).first('n');
  if (failed >= 10) return back('wait');
  const given = String((await req.formData()).get('password') || '');
  if (!same(await sign(env, `p|${given}`), await sign(env, `p|${env.PASSWORD}`))) {
    await env.DB.batch([env.DB.prepare('INSERT INTO logins (ts) VALUES (?)').bind(Date.now()), env.DB.prepare('DELETE FROM logins WHERE ts <= ?').bind(since)]);
    return back('no');
  }
  const until = String(Date.now() + SESSION_DAYS * 864e5);
  return reply(null, 303, { location: '/', 'set-cookie': cookie(`${until}.${await sign(env, until)}`, SESSION_DAYS * 86400, url) });
}
function page(ok, env, err) {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  const note = { no: 'That password is not right.', wait: 'Too many tries. Please wait 15 minutes.', setup: 'No password has been set yet.' }[err] || '';
  const html = DASHBOARD.replaceAll('__NONCE__', nonce).replace('__VIEW__', ok ? 'in' : 'out').replace('__NOTE__', note).replace('__SAMPLE__', env.SAMPLE === '1' ? '1' : '');
  return reply(html, 200, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  });
}
