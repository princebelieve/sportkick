# Deploy SpotKick with Vercel and Render

Vercel hosts the public game pages. Render runs the Express API only. The Render service URL is still internet reachable so the browser on Vercel can call its API, but it does not serve the game pages. MongoDB Atlas stores player accounts, matches, and the wallet ledger.

## 1. Put the code on GitHub

Create an empty private GitHub repository for the standalone project. In PowerShell from `C:\Users\ASUS\SpotKick-Rebuild`, run:

```powershell
git init -b main
git add .
git status --short
git commit -m "Prepare SpotKick for deployment"
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
git push -u origin main
```

Check the staged list before committing. The tracked `.env.example` contains configuration names. The actual `.env` and `node_modules` are ignored.

## 2. Create the database and Render API service

1. Create a MongoDB Atlas cluster. In Database Access, grant the app user `readWrite` on `spotkick`. In Network Access, allow the Render service's outbound IP ranges. Copy the Atlas Drivers URI, set its database path to `/spotkick`, and substitute your encoded password.
2. Choose **New → Web Service**, connect the GitHub repository, and use these settings. Choose a region close to your Atlas cluster.

| Render setting | Value |
| --- | --- |
| Language | Node |
| Branch | `main` |
| Root Directory | Leave blank |
| Build Command | `npm ci` |
| Start Command | `npm start` |
| Health Check Path | `/health` |

Set these Render environment variables:

| Name | Value |
| --- | --- |
| `MONGODB_URI` | Your Atlas URI for `spotkick` |
| `PAYSTACK_SECRET_KEY` | Your Paystack test secret key |
| `PAYSTACK_WEBHOOK_SECRET` | Only if Paystack supplies a separate signing secret |
| `PUBLIC_ORIGIN` | The Vercel production origin, with no trailing slash; set after step 3 |
| `PASS_PRICE_KOBO` | Optional; defaults to `10000` (₦100) |
| `PAYOUT_REVIEW_KEY` | Optional random secret of at least 32 characters for withdrawal review |

Render supplies `PORT` and `RENDER_EXTERNAL_URL`. In deployed mode, `/api/*` and `/health` are operational endpoints on Render. Other page requests return 404; Render does not host or redirect to the player-facing game. Keep database and Paystack secrets on Render only.

## 3. Deploy the public frontend to Vercel

1. Import the same GitHub repository into Vercel.
2. Set **Root Directory** to `frontend` and **Framework Preset** to **Other**. The `frontend` directory contains the static site and its Vercel build config, without the Express server.
3. Add the environment variable `SPOTKICK_API_ORIGIN` with the Render service's HTTPS origin and no trailing slash. Deploy.
4. Copy the Vercel production origin into Render's `PUBLIC_ORIGIN` environment variable, with no trailing slash, and redeploy Render. This enables browser requests from Vercel and sends Paystack checkout returns to the Vercel site.

Share the **Vercel URL** with players. The Render origin is used by the frontend for API operations and by Paystack for webhooks; it is not a player-facing website.

## 4. Configure Paystack and review the deployment

1. Open the Render URL followed by `/health`; expect `{"ok":true}`. The Render root returns 404 by design because it has no player-facing page.
2. In the Paystack test dashboard, set the webhook URL to the Render URL followed by `/api/paystack/webhook`.
3. Open the Vercel URL and test with two accounts in separate browser sessions. Deposit test funds for each player, buy passes, play a full match, and confirm the winner receives the pot or a draw returns both stakes. Request a test withdrawal and check its status in Transactions.
4. If a payment remains pending, use **Check status** under Transactions and inspect Paystack webhook deliveries and the Render service logs.

Paystack's optional transfer approval URL is the Render URL followed by `/api/paystack/transfer-approval`. Test the callback with a warm service; a sleeping free Render service may miss Paystack's short approval deadline. The withdrawal review page is hosted on Vercel at `/operations/withdrawals`; configure `PAYOUT_REVIEW_KEY` on Render to use it.

Render's free Web Service can take about a minute to wake after 15 minutes idle. Atlas free clusters have storage and inactivity limits. Use test balances for review deployments.

[Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) · [Render free services](https://render.com/docs/free) · [Render Web Services](https://render.com/docs/web-services) · [Vercel project configuration](https://vercel.com/docs/project-configuration/vercel-json) · [Paystack webhooks](https://paystack.com/docs/v2/developer-tools/integration/webhooks)
