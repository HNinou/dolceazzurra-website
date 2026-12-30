// Counts pages opened, active reading time, how far people scroll, and clicks.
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
  // A plain-text beacon still leaves when the page closes, and never slows the page down.
  const send = (o: object) => { try { navigator.sendBeacon(cfg.url + '/c', JSON.stringify({ id, ...o })); } catch { /* counting must never break the page */ } };
  const act = (n: string, v = '') => { if (!done.has(n + v)) { done.add(n + v); send({ t: 'e', n, v: v.trim().slice(0, 80) }); } };

  const measure = () => {
    const h = document.documentElement.scrollHeight;
    depth = Math.max(depth, Math.min(100, Math.round(((scrollY + innerHeight) / Math.max(h, 1)) * 100)));
  };
  const flush = () => { const now = `${seconds}|${depth}`; if (now !== sent) { sent = now; send({ t: 'p', s: seconds, d: depth }); } };
  const open = () => {
    id = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
    seconds = 0; depth = 0; sent = ''; done = new Set(); alive = Date.now();
    const q = new URLSearchParams(location.search);
    const touchMac = navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform);
    send({ t: 'v', p: location.pathname, r: document.referrer, l: navigator.language, w: touchMac ? -screen.width : screen.width, us: q.get('utm_source') || '', uc: q.get('utm_campaign') || '' });
    measure();
  };

  setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - alive < IDLE) seconds++; }, 1000);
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
    if (a.dataset.cta === 'book') return act('check-dates', a.closest('.sticky-cta') ? 'Bar at the bottom (phone)' : a.closest('header') ? 'Top of the page' : a.closest('.hero') ? 'Main photo' : a.closest('footer') ? 'Bottom of the page' : 'In the page');
    if (a.protocol === 'tel:') return act('phone');
    if (a.protocol === 'mailto:') return act('email', new URLSearchParams(a.search).get('subject') || '');
    if (a.hreflang && a.closest('.langs, .mobile-menu')) return act('language', a.hreflang);
    if (!a.host || a.host === location.host) return;
    if (a.host === 'wa.me') return act('whatsapp');
    if (/(^|\.)instagram\.com$/.test(a.host)) return act('instagram');
    if (/(^|\.)google\.[a-z.]+$/.test(a.host)) return act('map');
    if (a.host === cfg.book) return act('continue-booking');
    act('link', a.host.replace(/^www\./, ''));
  }, { capture: true });
}
