// Counts pages opened, active reading time, how far people scroll, which parts of a page they look at, and clicks.
// No cookies and nothing stored on the visitor's device. The one exception is the owner's own "stats-off" switch below.
const IDLE = 60_000; // after a minute without any sign of life, the clock stops

export function startStats() {
  const cfg = JSON.parse(document.getElementById('stats-config')?.textContent || '{}');
  if (!cfg.url) return;
  try {
    if (location.hash === '#stats-off') localStorage.setItem('stats-off', '1');
    if (location.hash === '#stats-on') localStorage.removeItem('stats-off');
    if (localStorage.getItem('stats-off')) return;
  } catch { /* storage blocked: count normally */ }
  if (navigator.webdriver && !cfg.url.startsWith('http://localhost')) return;

  let id = '', seconds = 0, depth = 0, sent = '', alive = Date.now();
  let done = new Set<string>();
  // Parts of the page carry data-part="reviews" and so on: the same short name in every language.
  const parts = [...document.querySelectorAll<HTMLElement>('main [data-part]')];
  let looked = new Map<number, number>(); // part -> seconds
  // A plain-text beacon still leaves when the page closes, and never slows the page down.
  const send = (o: object) => { try { navigator.sendBeacon(cfg.url + '/c', JSON.stringify({ id, ...o })); } catch { /* counting must never break the page */ } };
  const act = (n: string, v = '', to?: string) => { const k = `${n}|${v}|${to}`; if (!done.has(k)) { done.add(k); send({ t: 'e', n, v: v.trim().slice(0, 80), to }); } };

  /** Notes every part that is at least half on screen (or fills half the screen), and returns the one that takes up the most room. */
  const look = () => {
    let best = -1, most = 0;
    if (document.visibilityState === 'visible') parts.forEach((p, i) => {
      const r = p.getBoundingClientRect(), shown = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (shown <= 0) return;
      if (shown >= Math.min(r.height, innerHeight) / 2 && !looked.has(i)) looked.set(i, 0);
      if (shown > most) { most = shown; best = i; }
    });
    return best;
  };
  const measure = () => {
    const h = document.documentElement.scrollHeight;
    depth = Math.max(depth, Math.min(100, Math.round(((scrollY + innerHeight) / Math.max(h, 1)) * 100)));
    look();
  };
  const flush = () => { const b = [...looked].map(([i, s]) => [parts[i].dataset.part, i, s]), now = JSON.stringify([seconds, depth, b]); if (now !== sent) { sent = now; send({ t: 'p', s: seconds, d: depth, b }); } };
  const open = () => {
    id = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
    seconds = 0; depth = 0; sent = ''; done = new Set(); looked = new Map(); alive = Date.now();
    const q = new URLSearchParams(location.search);
    const touchMac = navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform);
    send({ t: 'v', p: location.pathname, r: document.referrer, l: navigator.language, w: touchMac ? -screen.width : screen.width, us: q.get('utm_source') || '', uc: q.get('utm_campaign') || '' });
    measure();
  };

  setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - alive < IDLE) { seconds++; const i = look(); if (i >= 0) looked.set(i, (looked.get(i) ?? 0) + 1); } }, 1000);
  for (const e of ['scroll', 'pointermove', 'pointerdown', 'keydown', 'touchstart']) addEventListener(e, () => { alive = Date.now(); }, { passive: true });
  addEventListener('scroll', measure, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); else alive = Date.now(); });
  addEventListener('pagehide', flush);
  addEventListener('pageshow', (e) => { if (e.persisted) open(); }); // came back with the browser's Back button
  open();

  const cal = document.querySelector<HTMLElement>('[data-booking-widget]');
  if (cal && 'IntersectionObserver' in window) {
    new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) act('calendar-seen'); }, { threshold: 0.4 }).observe(cal);
  }
  const wording: string = cal ? JSON.parse(cal.dataset.config || '{}').button?.text || '' : '';

  addEventListener('click', (ev) => {
    const el = ev.target as Element | null;
    if (!el?.closest || !ev.isTrusted) return; // isTrusted: only real clicks, not the ones our own code makes
    if (cal?.contains(el)) {
      const b = el.closest('button, a');
      const go = (b instanceof HTMLAnchorElement && b.host === cfg.book) || (!!wording && b?.textContent?.trim().toLowerCase() === wording.toLowerCase() && !(b as HTMLButtonElement).disabled);
      act(go ? 'continue-booking' : 'calendar-used');
      return;
    }
    const tile = el.closest<HTMLElement>('[data-gallery] .tile');
    if (tile) return act('photo', tile.dataset.alt || '');
    const q = el.closest('summary');
    if (q) return act('faq', q.textContent || '');
    const a = el.closest<HTMLAnchorElement>('a[href]');
    if (!a) return;
    const own = a.host === location.host;
    if (own && a.pathname !== location.pathname && !a.hreflang) {
      const where = a.closest<HTMLElement>('[data-part]')?.dataset.part ?? (a.closest('.sticky-cta') ? 'bar' : a.closest('footer') ? 'footer' : a.closest('header, .mobile-menu') ? 'menu' : 'page');
      act('inside', `${where}|${a.dataset.cta ? 'button' : a.querySelector('img') ? 'photo' : 'link'}`, a.pathname);
    }
    if (a.dataset.cta === 'book') return act('check-dates', a.closest('.sticky-cta') ? 'Bar at the bottom (phone)' : a.closest('header') ? 'Top of the page' : a.closest('.hero') ? 'Main photo' : a.closest('footer') ? 'Bottom of the page' : 'In the page');
    if (a.protocol === 'tel:') return act('phone');
    if (a.protocol === 'mailto:') return act('email', new URLSearchParams(a.search).get('subject') || '');
    if (a.hreflang && a.closest('.langs, .mobile-menu')) return act('language', a.hreflang);
    if (!a.host || own) return;
    if (a.host === 'wa.me') return act('whatsapp');
    if (/(^|\.)instagram\.com$/.test(a.host)) return act('instagram');
    if (/(^|\.)google\.[a-z.]+$/.test(a.host)) return act('map');
    if (a.host === cfg.book) return act('continue-booking');
    act('link', a.host.replace(/^www\./, ''));
  }, { capture: true });
}
