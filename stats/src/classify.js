// Turns raw request data into the few plain words we keep. Nothing here is stored as received.
export const LOCALES = ['en', 'fr', 'it', 'de', 'nl'];
export const EVENTS = ['check-dates', 'calendar-seen', 'calendar-used', 'continue-booking', 'whatsapp', 'phone', 'email', 'instagram', 'map', 'photo', 'faq', 'language', 'link', 'inside'];

const BOTS = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|embedly|monitor|uptime|curl|wget|python|java\/|go-http|node-fetch|axios|okhttp|scrapy|phantom|puppeteer|playwright|archive|validator|scan/i;
export const isBot = (ua) => !ua || ua.length < 20 || BOTS.test(ua);

export function device(ua, width) {
  if (/ipad|tablet|kindle|silk|playbook/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return 'Tablet';
  if (/mobi|iphone|ipod|android/i.test(ua)) return 'Phone';
  // iPads pretend to be Macs: a touch screen on a "Mac" is an iPad. The page sends a negative width for touch.
  if (/macintosh/i.test(ua) && width < 0) return 'Tablet';
  return 'Computer';
}
export function browser(ua) {
  if (/instagram/i.test(ua)) return 'Instagram app';
  if (/fban|fbav/i.test(ua)) return 'Facebook app';
  if (/edg(e|a|ios)?\//i.test(ua)) return 'Edge';
  if (/opr\/|opera/i.test(ua)) return 'Opera';
  if (/samsungbrowser/i.test(ua)) return 'Samsung';
  if (/firefox|fxios/i.test(ua)) return 'Firefox';
  if (/chrome|crios|chromium/i.test(ua)) return 'Chrome';
  if (/safari|applewebkit/i.test(ua)) return 'Safari';
  return 'Other';
}
export function os(ua) {
  if (/iphone|ipad|ipod/i.test(ua)) return 'iOS';
  if (/android/i.test(ua)) return 'Android';
  if (/windows/i.test(ua)) return 'Windows';
  if (/macintosh|mac os/i.test(ua)) return 'macOS';
  if (/cros/i.test(ua)) return 'ChromeOS';
  if (/linux/i.test(ua)) return 'Linux';
  return 'Other';
}

const SOURCES = [
  [/(^|\.)google\.[a-z.]+$|googlequicksearchbox/, 'Google'], [/(^|\.)bing\.com$/, 'Bing'], [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)ecosia\.org$/, 'Ecosia'], [/(^|\.)qwant\.com$/, 'Qwant'], [/(^|\.)yahoo\.[a-z.]+$/, 'Yahoo'],
  [/(^|\.)instagram\.com$/, 'Instagram'], [/(^|\.)(facebook\.com|fb\.me)$/, 'Facebook'], [/(^|\.)(whatsapp\.com|wa\.me)$/, 'WhatsApp'],
  [/(^|\.)pinterest\.[a-z.]+$/, 'Pinterest'], [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'LinkedIn'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'],
  [/(^|\.)(chatgpt|openai)\.com$/, 'ChatGPT'], [/(^|\.)claude\.ai$/, 'Claude'], [/(^|\.)perplexity\.ai$/, 'Perplexity'],
  [/(^|\.)airbnb\.[a-z.]+$/, 'Airbnb'], [/^book\.(dolceazzurra|lesalpagesdusoleil)\.com$/, 'Our booking site'],
  [/^(www\.)?dolceazzurra\.com$/, 'Dolce & Azzurra website'], [/^(www\.)?lesalpagesdusoleil\.com$/, 'Les Alpages du Soleil website'], [/(^|\.)archello\.com$/, 'Archello'],
];
const nameHost = (h) => (SOURCES.find(([re]) => re.test(h)) || [])[1];

export function source(referrer, utmSource, siteHost) {
  const utm = clean(utmSource, 40).toLowerCase();
  if (utm) return nameHost(utm) || nameHost(`${utm}.com`) || utm;
  let host = '';
  try { host = new URL(referrer).hostname.toLowerCase(); } catch { return 'Direct'; }
  if (!host || host === siteHost || host === siteHost.replace(/^www\./, '')) return 'Direct';
  // Only the site name is kept, never the full address the visitor came from.
  return nameHost(host) || host.replace(/^www\./, '').slice(0, 60);
}

/** '/fr/villa/' -> { locale: 'fr', page: 'villa' }. Unknown addresses are grouped under 404. `site` is an entry of SITES. */
export function pageOf(path, site) {
  const parts = String(path || '/').split('/').filter(Boolean);
  const locale = LOCALES.includes(parts[0]) && parts[0] !== site.home ? parts.shift() : site.home;
  const page = parts.length === 0 ? 'home' : parts.length === 1 && site.pages.includes(parts[0]) ? parts[0] : '404';
  return { locale, page };
}

/** Parts of a page as sent by the counter: [[key, place, seconds], ...]. Anything else is dropped. */
export function partsOf(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 30).filter((x) => Array.isArray(x) && /^[a-z0-9-]{1,30}$/.test(x[0])).map(([k, pos, s]) => [k, int(pos, 0, 99), int(s, 0, 3600)]);
}

export const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
export const int = (n, min, max) => Math.min(max, Math.max(min, Math.round(Number(n)) || 0));
