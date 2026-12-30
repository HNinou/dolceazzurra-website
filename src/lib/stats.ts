// Address of our own visit counter (the small service in /stats). Empty = the site counts nothing and ships no counting code.
export const statsUrl: string = import.meta.env.PUBLIC_STATS_URL ?? 'https://villa-stats.villa-stats.workers.dev';
