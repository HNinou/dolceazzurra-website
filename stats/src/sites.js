// The websites this service counts. The domain a signal comes from decides which property it belongs to.
// To add one: a line here, a name in dashboard.html (SITE, and PAGE for new pages), and the counter on that website.
export const SITES = {
  villa: { host: 'www.dolceazzurra.com', home: 'en', pages: ['home', 'villa', 'gallery', 'alassio', 'services', 'book', 'legal', 'privacy', '404'] },
  chalet: { host: 'www.lesalpagesdusoleil.com', home: 'fr', pages: ['home', 'chalet', 'gallery', 'winter', 'summer', 'access', 'services', 'book', 'legal', 'terms', 'privacy', '404'] },
};

/** Which property does this Origin header belong to? DEV_ORIGINS ("villa=http://localhost:4321 chalet=...") is for local tests only. */
export function siteOf(origin, dev = '') {
  for (const [k, s] of Object.entries(SITES)) if (origin === `https://${s.host}`) return k;
  for (const pair of dev.split(' ').filter(Boolean)) { const i = pair.indexOf('='); if (origin === pair.slice(i + 1) && Object.hasOwn(SITES, pair.slice(0, i))) return pair.slice(0, i); }
  return null;
}
