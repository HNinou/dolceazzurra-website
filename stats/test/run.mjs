// Starts the service on this computer with an empty database and checks everything it does.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import * as C from '../src/classify.js';
import { SITES, siteOf } from '../src/sites.js';

const dir = mkdtempSync(path.join(tmpdir(), 'villa-stats-')), PORT = 8791, U = `http://localhost:${PORT}`, SITE = 'https://www.dolceazzurra.com', CHALET = 'https://www.lesalpagesdusoleil.com';
const wr = path.resolve('node_modules/.bin/wrangler');
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
let n = 0; const ok = (name, a, b) => { assert.deepEqual(a, b, name); n++; console.log('  ok', name); };
const sql = (q) => JSON.parse(execFileSync(wr, ['d1', 'execute', 'villa-stats', '--local', '--persist-to', dir, '--json', '--command', q], { encoding: 'utf8' }))[0].results;

ok('Google', C.source('https://www.google.it/', '', 'www.dolceazzurra.com'), 'Google');
ok('fake google is not Google', C.source('https://notgoogle.com/', '', 'www.dolceazzurra.com'), 'notgoogle.com');
ok('Instagram', C.source('https://l.instagram.com/?u=x', '', 'www.dolceazzurra.com'), 'Instagram');
ok('own site is Direct', C.source(SITE + '/villa/', '', 'www.dolceazzurra.com'), 'Direct');
ok('utm wins', C.source('https://x.com', 'Instagram', 'www.dolceazzurra.com'), 'Instagram');
ok('newsletter', C.source('', 'Newsletter', 'www.dolceazzurra.com'), 'newsletter');
ok('page fr', C.pageOf('/fr/villa/', SITES.villa), { locale: 'fr', page: 'villa' });
ok('page home', C.pageOf('/', SITES.villa), { locale: 'en', page: 'home' });
ok('page unknown', C.pageOf('/wp-admin/x', SITES.villa), { locale: 'en', page: '404' });
ok('chalet: French is at the root', [C.pageOf('/', SITES.chalet), C.pageOf('/en/winter/', SITES.chalet), C.pageOf('/villa/', SITES.chalet)], [{ locale: 'fr', page: 'home' }, { locale: 'en', page: 'winter' }, { locale: 'fr', page: '404' }]);
ok('property by domain', [siteOf(SITE), siteOf(CHALET), siteOf('https://lesalpagesdusoleil.com.evil.example'), siteOf('null'), siteOf(''), siteOf('http://localhost:4322')], ['villa', 'chalet', null, null, null, null]);
ok('property on this computer', siteOf('http://localhost:4322', 'villa=http://localhost:4321 chalet=http://localhost:4322'), 'chalet');
ok('from one property to the other', C.source('https://www.dolceazzurra.com/', '', 'www.lesalpagesdusoleil.com'), 'Dolce & Azzurra website');
ok('iPad posing as Mac', C.device(MAC, -1024), 'Tablet');
ok('bot', [C.isBot('Mozilla/5.0 (compatible; Googlebot/2.1)'), C.isBot(MAC), C.isBot('')], [true, false, true]);

execFileSync(wr, ['d1', 'migrations', 'apply', 'villa-stats', '--local', '--persist-to', dir], { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const srv = spawn(wr, ['dev', '--port', PORT, '--persist-to', dir, '--test-scheduled', '--var', 'PASSWORD:test-password-1', '--var', 'SAMPLE:', '--var', 'DEV_ORIGINS:'], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let log = ''; srv.stdout.on('data', (d) => log += d); srv.stderr.on('data', (d) => log += d);
const send = (o, h = {}) => fetch(U + '/c', { method: 'POST', body: typeof o === 'string' ? o : JSON.stringify(o), headers: { origin: SITE, 'user-agent': PHONE, 'cf-connecting-ip': '1.2.3.4', ...h } }).then((r) => r.status);
const id = (c) => c.repeat(24);
try {
  for (let i = 0; ; i++) { try { await fetch(U + '/robots.txt'); break; } catch { if (i > 60) throw new Error('did not start\n' + log); await new Promise((r) => setTimeout(r, 500)); } }

  ok('view accepted', await send({ t: 'v', id: id('a'), p: '/fr/', r: 'https://www.google.fr/', l: 'fr-FR', w: 390 }), 204);
  ok('second page', await send({ t: 'v', id: id('b'), p: '/fr/book/', r: SITE + '/fr/', l: 'fr-FR', w: 390 }), 204);
  ok('time', await send({ t: 'p', id: id('a'), s: 40, d: 80 }), 204);
  await send({ t: 'p', id: id('a'), s: 25, d: 50 });
  await send({ t: 'p', id: id('b'), s: 999999, d: 900 });
  await send({ t: 'e', id: id('b'), n: 'continue-booking' }); await send({ t: 'e', id: id('b'), n: 'continue-booking' });
  await send({ t: 'e', id: id('a'), n: 'faq', v: "x'); DROP TABLE visits;--" });
  await send({ t: 'e', id: id('z'), n: 'whatsapp' });
  // a click and a reading time that overtake their page must still be counted
  const early = [send({ t: 'e', id: id('c'), n: 'calendar-seen' }), send({ t: 'p', id: id('c'), s: 12, d: 30 })];
  await new Promise((r) => setTimeout(r, 200));
  ok('other device', await send({ t: 'v', id: id('c'), p: '/', r: '', l: 'de-DE', w: 1440 }, { 'user-agent': MAC }), 204); await Promise.all(early);
  ok('unknown action refused', await send({ t: 'e', id: id('a'), n: 'hack' }), 400);
  ok('other website refused', await send({ t: 'v', id: id('d'), p: '/' }, { origin: 'https://evil.example' }), 403);
  ok('no origin refused', await send({ t: 'v', id: id('d'), p: '/' }, { origin: '' }), 403);
  ok('junk refused', [await send('{'), await send('null'), await send({ t: 'v', id: 'x' }), await send('x'.repeat(3000))], [400, 400, 400, 413]);
  ok('bot ignored', await send({ t: 'v', id: id('e'), p: '/' }, { 'user-agent': 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com)' }), 204);
  ok('many clicks capped', await (async () => { for (let i = 0; i < 50; i++) await send({ t: 'e', id: id('c'), n: 'photo', v: 'p' + i }); return 1; })(), 1);

  for (const p of ['/api/stats?from=2026-01-01&to=2030-01-01', '/api/years', '/api/export?table=visits']) ok('locked ' + p.slice(0, 11), (await fetch(U + p)).status, 401);
  ok('login page shows no data view', (await (await fetch(U)).text()).includes('data-view="out"'), true);
  const login = (pw, h = {}) => fetch(U + '/login', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password: pw }), headers: h });
  ok('wrong password', (await login('nope')).headers.get('location'), '/?e=no');
  ok('login from another site', (await login('test-password-1', { origin: 'https://evil.example' })).headers.get('location'), '/?e=no');
  const good = await login('test-password-1'), cookie = good.headers.get('set-cookie').split(';')[0];
  ok('cookie is protected', /HttpOnly; SameSite=Strict/.test(good.headers.get('set-cookie')), true);
  // with 'no-referrer' browsers send "Origin: null" and nobody can sign in
  ok('sign-in form keeps its origin', good.headers.get('referrer-policy'), 'same-origin');
  ok('forged cookie', (await fetch(U + '/api/years', { headers: { cookie: 'stats=9999999999999.' + '0'.repeat(64) } })).status, 401);
  const get = (p) => fetch(U + p, { headers: { cookie } }).then((r) => r.json());
  const R = 'from=2026-01-01&to=2099-01-01';
  const s = await get('/api/stats?' + R);
  ok('totals', s.total, { visits: 2, visitors: 2, views: 3, seconds: 1826, short: 0 });
  ok('time keeps the highest, capped', [s.pages.find((p) => p.k === 'book').seconds, s.pages.find((p) => p.k === 'home').seconds], [3600, 26]);
  ok('click that arrived before its page is counted', s.actions.find((a) => a.k === 'calendar-seen')?.n, 1);
  ok('sources', s.sources, [{ k: 'Direct', n: 1 }, { k: 'Google', n: 1 }]);
  ok('devices', s.devices.map((d) => d.k).sort(), ['Computer', 'Phone']);
  ok('booking counted once', s.actions.find((a) => a.k === 'continue-booking').n, 1);
  ok('click from unknown page dropped', s.actions.some((a) => a.k === 'whatsapp'), false);
  ok('SQL text stays text', s.details.find((d) => d.name === 'faq').k, "x'); DROP TABLE visits;--");
  ok('filter', (await get(`/api/stats?${R}&source=Google&action=continue-booking&page=book`)).total.visits, 1);
  ok('filter none', (await get(`/api/stats?${R}&country=XX`)).total.visits, 0);
  ok('export has no visitor code', Object.keys((await get('/api/export?table=visits')).rows[0]).includes('visitor'), false);
  ok('export wrong table', (await fetch(U + '/api/export?table=salts', { headers: { cookie } })).status, 400);
  ok('years', (await get('/api/years')).months.map((m) => [m.visits, m.bookings]), [[2, 1]]);
  ok('CSP', /default-src 'none'/.test((await fetch(U)).headers.get('content-security-policy')), true);
  // the second property: same person, same day, same phone
  ok('chalet view accepted', await send({ t: 'v', id: id('1'), p: '/', r: 'https://www.google.fr/', l: 'fr-FR', w: 390 }, { origin: CHALET }), 204);
  await send({ t: 'v', id: id('2'), p: '/en/winter/', l: 'fr-FR', w: 390 }, { origin: CHALET }); await send({ t: 'e', id: id('2'), n: 'calendar-used' }, { origin: CHALET });
  const [both, villa, chalet] = await Promise.all(['', '&site=villa', '&site=chalet'].map((x) => get('/api/stats?' + R + x)));
  ok('visits per property', [both, villa, chalet].map((x) => x.total.visits), [3, 2, 1]);
  ok('villa figures unchanged', { ...villa.total }, s.total);
  ok('chalet pages', chalet.pages.map((p) => p.k).sort(), ['home', 'winter']);
  ok('chalet language', chalet.locales, [{ k: 'fr', n: 1 }]);
  ok('side by side', both.sites, [{ k: 'chalet', n: 1, calendar: 1, booking: 0 }, { k: 'villa', n: 2, calendar: 0, booking: 1 }]);
  ok('years per property', (await Promise.all(['', '?site=villa', '?site=chalet'].map((x) => get('/api/years' + x)))).map((y) => y.months.map((m) => [m.visits, m.bookings])), [[[3, 1]], [[2, 1]], [[1, 0]]]);
  ok('unknown property is empty', (await get('/api/stats?' + R + '&site=x')).total.visits, 0);
  ok('nobody can be followed between properties', sql('SELECT COUNT(DISTINCT visitor) AS n FROM visits')[0].n, 3);
  ok('backup says which property', (await get('/api/export?table=visits')).rows.map((r) => r.site), ['villa', 'villa', 'chalet']);
  // parts of a page, where people go next, and what comes before a booking
  const V2 = { 'cf-connecting-ip': '9.9.9.9' }, step = () => new Promise((r) => setTimeout(r, 15));
  await send({ t: 'v', id: id('f'), p: '/', w: 390 }, V2); await step();
  await send({ t: 'p', id: id('f'), s: 20, d: 60, b: [['top', 0, 12], ['reviews', 5, 3], ['Bad Name', 1, 1], 'x', null, ['photos', 2, -5]] }, V2);
  await send({ t: 'p', id: id('f'), s: 25, d: 60, b: [['top', 0, 9], ['reviews', 5, 8]] }, V2);
  await send({ t: 'e', id: id('f'), n: 'inside', v: 'reviews|link', to: '/fr/villa/' }, V2);
  await send({ t: 'v', id: id('g'), p: '/villa/', w: 390 }, V2); await step(); await send({ t: 'v', id: id('h'), p: '/fr/villa/', w: 390 }, V2); await step();
  await send({ t: 'v', id: id('i'), p: '/fr/book/', w: 390 }, V2); await step(); await send({ t: 'e', id: id('i'), n: 'continue-booking' }, V2);
  await send({ t: 'p', id: id('i'), s: 5, d: 60, b: 'junk' }, V2);
  await send({ t: 'p', id: id('h'), s: 5, d: 60, b: Array.from({ length: 60 }, (_, i) => ['part-' + i, i, 1]) }, V2);
  const D = (await get('/api/stats?' + R + '&site=villa')), I = D.inside;
  ok('parts keep their longest time and their place', I.parts.filter((p) => p.page === 'home'), [{ page: 'home', k: 'top', n: 1, seconds: 12 }, { page: 'home', k: 'photos', n: 1, seconds: 0 }, { page: 'home', k: 'reviews', n: 1, seconds: 8 }]);
  ok('at most 30 parts per page', I.parts.filter((p) => p.page === 'villa').length, 30);
  ok('visits with parts', I.seen, { home: 1, villa: 1 });
  ok('link inside the website', I.links, [{ page: 'home', k: 'reviews|link|villa', n: 1 }]);
  ok('links are not mixed with other clicks', [D.actions, D.details].flat().some((x) => x.k === 'inside' || x.name === 'inside'), false);
  const next = (p) => I.next.filter((x) => x.page === p).map((x) => [x.k, x.n]).sort();
  ok('next page; same page in another language counts once', [next('villa'), next('book')], [[['book', 1]], [['>booking', 2]]]);
  ok('next page from home', next('home'), [['>left', 1], ['book', 1], ['villa', 1]]);
  ok('before a booking', I.before.map((x) => [x.k, x.booked, x.other]).sort(), [['book', 2, 0], ['home', 2, 1], ['villa', 1, 0]]);
  ok('chalet does not see villa parts', (await get('/api/stats?' + R + '&site=chalet')).inside.parts, []);
  ok('both together: no page details', (await get('/api/stats?' + R)).inside, null);
  // the log of changes
  const note = (o, h = {}) => fetch(U + '/api/notes', { method: 'POST', body: typeof o === 'string' ? o : JSON.stringify(o), headers: { cookie, origin: U, ...h } });
  ok('log is locked', [(await fetch(U + '/api/notes')).status, (await note({ day: '2026-01-02', site: '', text: 'x' }, { cookie: '' })).status], [401, 401]);
  ok('log refuses other websites', [(await note({ day: '2026-01-02', site: '', text: 'x' }, { origin: SITE })).status, (await note({ day: '2026-01-02', site: '', text: 'x' }, { origin: '' })).status], [403, 403]);
  ok('log refuses junk', await Promise.all(['{', 'null', { day: '2026-02-31', site: '', text: 'x' }, { day: '2099-01-01', site: '', text: 'x' }, { day: '2026-01-02', site: 'x', text: 'x' }, { day: '2026-01-02', site: '', text: '  ' }].map(async (o) => (await note(o)).status)), Array(6).fill(400));
  await note({ day: '2026-01-02', site: 'villa', text: 'Moved the <b>reviews</b> up' });
  const list = await (await note({ day: '2026-01-05', site: '', text: "New photo'); DROP TABLE notes;--" })).json();
  ok('log keeps notes, newest first', list.map((x) => [x.day, x.site, x.text]), [['2026-01-05', '', "New photo'); DROP TABLE notes;--"], ['2026-01-02', 'villa', 'Moved the breviews/b up']]);
  ok('note removed', (await (await note({ remove: list[0].id })).json()).length, 1);
  ok('backup of parts and notes', [(await get('/api/export?table=sections')).rows.length, (await get('/api/export?table=notes')).rows[0].site], [33, 'villa']);
  ok('first day counted', (await get('/api/years?site=villa')).first, sql('SELECT MIN(day) AS d FROM visits')[0].d);
  await fetch(U + '/__scheduled'); // must leave today's key alone
  for (let i = 0; i < 10; i++) await login('bad');
  ok('locked after 10 wrong tries, even with the right password', (await login('test-password-1')).headers.get('location'), '/?e=wait');
  ok('signals capped at 40 per page', sql(`SELECT COUNT(*) AS n FROM events WHERE view = '${id('c')}'`)[0].n, 40);
  ok('today\'s key kept', sql('SELECT COUNT(*) AS n FROM salts')[0].n, 1);
  ok('no IP address or browser text stored', JSON.stringify([sql('SELECT * FROM visits'), sql('SELECT * FROM views'), sql('SELECT * FROM events')]).match(/1\.2\.3\.4|Mozilla/), null);
  console.log(`\n${n} checks passed`);
} catch (e) { console.error(e.message, '\n', log.slice(-1500)); process.exitCode = 1; }
finally { try { process.kill(-srv.pid); } catch {} setTimeout(() => { rmSync(dir, { recursive: true, force: true }); process.exit(); }, 500); }
