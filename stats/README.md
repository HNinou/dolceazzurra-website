# Visitor statistics

Our own visit counter for two websites, www.dolceazzurra.com and www.lesalpagesdusoleil.com: no cookies, no IP addresses stored, data kept for good. It runs on a free Cloudflare account and is separate from the websites.

- `src/worker.js` receives visits (`/c`) and shows the private dashboard (`/`). `src/queries.js` does the sums, `src/classify.js` turns raw data into plain words.
- `src/sites.js` lists the properties. The domain a visit comes from decides which property it belongs to. A new property needs a line there, its name in `src/dashboard.html`, and the counter on its website.
- `src/scripts/stats.ts` in each website sends the visits (the chalet has its own copy). It is only included when `src/lib/stats.ts` has an address.
- Parts of a page carry `data-part="reviews"` (same name in every language). The counter notes which parts were on screen and which one filled most of it, second by second. When you add or rename a part, give it a name there and, if you like, a readable one in `PART` in `src/dashboard.html`.
- The owner's log of changes (table `notes`) is written on the dashboard itself; everything else there is read-only.
- To tell two visits apart, website + IP address + browser are mixed with a random key and turned into a code. The key is deleted every night, so codes cannot be traced back or linked from one day or one website to the next.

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

To update it later: apply new migrations (step 3) first, then deploy (step 5).
