// Writes INVENTED visits for trying the dashboard on this computer. Never load this on Cloudflare.
import { writeFileSync } from 'node:fs';
let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const pick = (o) => { let r = rnd() * Object.values(o).reduce((a, b) => a + b), k; for (k in o) if ((r -= o[k]) < 0) return k; return k; };
const q = (v) => typeof v === 'number' ? v : `'${String(v).replaceAll("'", "''")}'`;
const out = { visits: [], views: [], events: [] }; let vid = 0, eid = 0;
const season = [.6, .7, .9, 1.2, 1.5, 1.6, 1.5, 1.2, .9, .6, .5, .7], typical = { home: 38, villa: 75, chalet: 70, gallery: 60, alassio: 45, winter: 50, summer: 35, access: 40, services: 30, book: 90 };
const next = { villa: { villa: 30, gallery: 28, book: 22, alassio: 12, services: 8 }, chalet: { chalet: 26, gallery: 26, book: 22, winter: 12, summer: 6, access: 8 } };
const start = new Date(process.argv[3] || '2025-02-01'), end = new Date();
for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
  const day = d.toISOString().slice(0, 10), grow = 1 + (d - start) / 864e5 / 365 * .35;
  for (let n = Math.round((5 + rnd() * 8) * season[d.getUTCMonth()] * grow); n > 0; n--) {
    const id = ++vid, site = rnd() < .42 ? 'chalet' : 'villa', c = pick({ FR: 34, IT: 24, DE: 16, CH: 8, GB: 7, BE: 4, NL: 4, US: 3 }), l = { FR: 'fr', BE: 'fr', IT: 'it', DE: 'de', CH: pick({ fr: 1, de: 1, it: 1 }) }[c] || 'en', dev = pick({ Phone: 62, Computer: 31, Tablet: 7 });
    let t = Math.min(+new Date(day + 'T08:00Z') + rnd() * 12 * 36e5, Date.now() - 6e4); const src = pick({ Google: 42, Direct: 24, Instagram: 16, Airbnb: 6, Facebook: 4, Archello: 3, ChatGPT: 3, Bing: 2 });
    const n2 = 1 + Math.floor(-Math.log(1 - rnd() * .97) * 1.6), pages = ['home']; for (let i = 1; i < n2; i++) pages.push(pick(next[site]));
    out.visits.push([site, id, 's' + id, day, t, t, 'home', l, l, c, dev, dev === 'Phone' ? pick({ Safari: 6, Chrome: 4 }) : pick({ Chrome: 6, Safari: 3, Firefox: 1 }), dev === 'Phone' ? pick({ iOS: 6, Android: 4 }) : pick({ macOS: 4, Windows: 6 }), src, src === 'Instagram' && rnd() < .3 ? 'story' : '']);
    pages.forEach((p, i) => { const v = `s${id}x${i}`, sec = Math.round(Math.min(900, typical[p] * Math.exp((rnd() + rnd() + rnd() - 1.7) * 1.3)));
      out.views.push([v, id, day, t, p, l, sec, Math.round(25 + rnd() * 75)]);
      const e = (name, label = '') => out.events.push([++eid, v, id, day, t, p, name, label]);
      if (p === 'book' || (p === 'home' && rnd() < .35)) { e('calendar-seen'); if (rnd() < .45) { e('calendar-used'); if (rnd() < .3) e('continue-booking'); } }
      if (rnd() < .12) e('check-dates', pick({ 'Top of the page': 3, 'Bar at the bottom (phone)': 5, 'Main photo': 4 })); if (rnd() < .025) e('whatsapp'); if (rnd() < .012) e('email'); if (rnd() < .006) e('phone'); if (rnd() < .02) e('instagram');
      if (p === 'gallery' && rnd() < .5) e('photo', pick({ 'Infinity pool at sunset': 3, 'Covered patio': 2, 'Bay of Alassio': 2 })); if (p === 'book' && rnd() < .3) e('faq', pick({ 'Is the pool heated?': 4, 'How do we get there?': 3, 'Is the pool safe for children?': 2 }));
      t += sec * 1000; });
  }
}
const cols = { visits: 'site,id,visitor,day,start,last,entry,locale,lang,country,device,browser,os,source,campaign', views: 'id,visit,day,ts,page,locale,seconds,scroll', events: 'id,view,visit,day,ts,page,name,label' };
const lines = []; for (const [t, r] of Object.entries(out)) for (let i = 0; i < r.length; i += 200) lines.push(`INSERT OR IGNORE INTO ${t} (${cols[t]}) VALUES ${r.slice(i, i + 200).map((x) => `(${x.map(q)})`).join(',')};`);
writeFileSync(process.argv[2], lines.join('\n')); console.log(Object.entries(out).map(([k, v]) => `${k} ${v.length}`).join(', '));
