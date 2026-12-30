# Villa statistics

Our own visit counter: no cookies, no IP addresses stored, data kept for good. It runs on a free Cloudflare account and is separate from the website.

- `src/worker.js` receives visits (`/c`) and shows the private dashboard (`/`). `src/queries.js` does the sums, `src/classify.js` turns raw data into plain words.
- `src/scripts/stats.ts` in the website sends the visits. It is only included when `src/lib/stats.ts` has an address.
- To tell two visits apart, IP address + browser are mixed with a random key and turned into a code. The key is deleted every night, so codes cannot be traced back or linked from one day to the next.

## Try it on this computer (invented data)

    cp .dev.vars.example .dev.vars
    npm install
    npx wrangler d1 migrations apply villa-stats --local
    node test/sample.mjs sample.sql && npx wrangler d1 execute villa-stats --local --file sample.sql && rm sample.sql
    npm run dev

`npm test` checks the whole service against an empty temporary database.

## Put it online (once)

1. `npx wrangler login`
2. `npx wrangler d1 create villa-stats --jurisdiction eu`, then copy the `database_id` into `wrangler.jsonc`
3. `npx wrangler d1 migrations apply villa-stats --remote`
4. `npx wrangler secret put PASSWORD` (the owner types it, 10 characters or more; never write it in a file)
5. `npm run deploy`, then put the address it prints in `src/lib/stats.ts`
