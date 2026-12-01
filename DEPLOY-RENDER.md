# Deploy SpotKick on a free Render Web Service

One Render Web Service serves both the website and API. MongoDB Atlas stores player accounts, matches, and the wallet ledger. The code initializes its database indexes when the server starts.

## 1. Put the code on GitHub

Create an empty private GitHub repository for the standalone project. In PowerShell from C:\Users\ASUS\SpotKick-Rebuild, run:

```powershell
git init -b main
git add .
git status --short
git commit -m "Prepare SpotKick for Render"
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
git push -u origin main
```

Check the staged list before committing. The tracked .env.example contains configuration names. The actual .env and node_modules are ignored.

## 2. Create the database and Web Service

1. Create a Free cluster in MongoDB Atlas. In Database Access, grant your app user readWrite on spotkick. In Network Access, allow the Render service's outbound IP ranges before deploying. Copy the Atlas Drivers URI, set its database path to /spotkick, and substitute your encoded password.
2. Choose **New → Web Service**, connect the GitHub repository, and use the settings below. Choose a region close to your Atlas cluster.

| Render setting | Value |
| --- | --- |
| Language | Node |
| Branch | main |
| Root Directory | Leave blank |
| Instance Type | Free |
| Build Command | npm ci |
| Start Command | npm start |
| Health Check Path | /health |

Set these **Environment Variables** on the Web Service:

| Name | Value |
| --- | --- |
| MONGODB_URI | Your Atlas URI for spotkick |
| PAYSTACK_SECRET_KEY | Your Paystack test secret key for this review deployment |
| PAYSTACK_WEBHOOK_SECRET | Set only if your Paystack webhook has a separate signing secret |
| PASS_PRICE_KOBO | Optional. The current default, 10000, is ₦100 |
| PUBLIC_ORIGIN | Optional. Set this to your verified HTTPS custom domain if you later add one |

Render supplies PORT and RENDER_EXTERNAL_URL. SpotKick uses the latter for the checkout return URL when PUBLIC_ORIGIN is unset. Keep the database URL and Paystack secrets in Render's dashboard.

## 3. Connect Paystack and run the review

1. Open the Render service's HTTPS URL. Then open its /health endpoint and expect **{"ok":true}**.
2. In the Paystack dashboard, choose **Test** and set the webhook URL to the Render service's HTTPS URL followed by **/api/paystack/webhook**. Use the exact URL shown by Render. The webhook goes to the Render server.
3. Create two accounts in separate browser sessions. Deposit test funds for each player. Buy a pass for each player, share an invite, and play a full match. Confirm that the winner's wallet receives the pot and that a draw returns both stakes. Request a test withdrawal and check its status in Transactions.
4. If a completed payment still shows pending, use **Check status** under Transactions and inspect the webhook delivery in Paystack and the service logs in Render.

Render's free Web Service can take about a minute to wake after 15 minutes idle. Atlas Free has limited storage and can pause after extended inactivity. Use this setup for review with test balances.

[Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) · [Render free services](https://render.com/docs/free) · [Render Web Services](https://render.com/docs/web-services) · [Paystack webhook setup](https://paystack.com/docs/v2/developer-tools/integration/webhooks)

## Withdrawal review

In Render, set an optional PAYOUT_REVIEW_KEY to a randomly generated secret of at least 32 characters. Keep it with the operator. Open /operations/withdrawals on the deployed app and enter the key to review or reconcile a transfer. For API access, the operator can GET /api/operations/withdrawals with the key as an Authorization Bearer token to list up to 100 pending withdrawals, and POST a JSON body with the withdrawal reference to the same endpoint to ask Paystack to verify it. This operation never starts another transfer. If Paystack cannot find or confirm it, keep the original wallet hold in place and investigate the reference in the Paystack dashboard before taking action.

The optional Paystack transfer approval URL is the Render HTTPS URL followed by /api/paystack/transfer-approval. Follow the provider's dashboard documentation. A sleeping free Render service can miss Paystack's short approval deadline, so test this callback with a warm service and keep Dashboard approval available for review.

## Optional Vercel frontend

Vercel Hobby is for personal, non-commercial use. For a business review or commercial launch, use a plan that permits the intended use. See https://vercel.com/docs/plans/hobby.

1. Deploy the backend first using the Render steps above. Keep MONGODB_URI, PAYSTACK_SECRET_KEY and PAYOUT_REVIEW_KEY on Render.
2. Import the same GitHub repository into Vercel. Keep the root directory at the repository root and the framework preset as Other. The committed vercel.json builds and publishes the frontend.
3. Set the Vercel environment variable SPOTKICK_API_ORIGIN to the Render service's HTTPS origin, with no trailing slash. Deploy.
4. Set PUBLIC_ORIGIN on Render to the Vercel HTTPS origin, with no trailing slash. Redeploy Render so browser requests from Vercel are allowed and Paystack checkout returns to Vercel.
5. Share the Vercel URL for the game. Paystack webhooks and optional transfer approval still go to the Render HTTPS endpoints. The Render API needs to remain internet reachable for this setup.
