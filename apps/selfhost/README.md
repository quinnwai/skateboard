# Prototype B: self-hosted Crew Board

Excalidraw board, one Cloudflare Worker, one Durable Object, R2 for files, Cloudflare Access for sign-in. Everything fits Cloudflare's free tiers.

## Run it locally

```bash
npm install
```

```bash
cd apps/selfhost && echo DEV_MODE=1 > .dev.vars && npm run build && npx wrangler dev --port 8787
```

Open http://localhost:8787 in two tabs. Each tab is a different tester. `DEV_MODE=1` skips Access and must never be set in production.

For live reload while editing, run `npx wrangler dev --port 8787` in one terminal and `npm run dev -w apps/selfhost` in another, then open the Vite URL.

## Deploy (about 20 minutes, once)

You need a free Cloudflare account. Nothing below needs a card except R2, which asks for one even on the free tier.

1. Sign in to Wrangler and create the bucket:

```bash
cd apps/selfhost && npx wrangler login
```

```bash
npx wrangler r2 bucket create crew-board-files
```

2. Deploy:

```bash
npm run deploy
```

Wrangler prints the URL, `https://crew-board.<your-subdomain>.workers.dev`. It shows "Not invited" until step 4 is done. That is expected.

3. Turn on Access for that URL. In the Cloudflare dashboard: **Workers & Pages › crew-board › Settings › Domains & Routes**, then on the `workers.dev` row choose **Enable Cloudflare Access**. If your dashboard has no such option, use **Zero Trust › Access › Applications › Add an application › Self-hosted** with the workers.dev hostname.
4. Set who may enter. In **Zero Trust › Access › Applications › crew-board**:
   - **Login methods:** One-time PIN (the code arrives by email; friends need no account).
   - **Policy:** Allow, Include › Emails › each crew member's address.
   - Copy the **Application Audience (AUD) tag**, and your team domain from **Zero Trust › Settings › Custom pages** (it looks like `yourteam.cloudflareaccess.com`).
5. Put those two values in `wrangler.toml` under `[vars]` (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`), optionally list the same emails in `ALLOWED_EMAILS`, and run `npm run deploy` again.
6. Send the URL to the crew. On iPhone: Share › Add to Home Screen. On Android: menu › Install app.

## Limits

| | Free tier | This app |
| --- | --- | --- |
| R2 storage | 10 GB-month | refuses uploads past 9 GB |
| Upload size | Worker request body 100 MB | 95 MB per file (after the phone shrinks it) |
| Durable Object | 100,000 requests a day | one board, a few hundred messages a session |
| Access | 50 users | 6–8 people |

## How it fits together

- `worker/index.ts`: API routes, the `BoardRoom` Durable Object, R2 file serving with range requests (iPhone Safari needs them to play video).
- `src/selfhostStore.ts`: the shared `Store` interface over a WebSocket, plus the Excalidraw scene channel.
- `src/ExcalidrawBoard.tsx`: stock Excalidraw. A clip is an image element plus a title; frames are the groups.
- Everything else (feed, player, notes, comments, upload, snapshots, Trash) is shared with Prototype A in `packages/core`.
