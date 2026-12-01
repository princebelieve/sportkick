# Deploy SpotKick on a free Render Web Service

One Render Web Service serves both the website and API. PostgreSQL stores player accounts, matches, and the wallet ledger. The code initializes its tables when the server starts.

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

1. In the Render Dashboard, choose **New → Postgres**. Name it **spotkick-db**, select **Free**, and choose a region. Copy its **Internal Database URL** once it is available. If you already have a PostgreSQL database for this review deployment, use its connection string instead.
2. Choose **New → Web Service**, connect the GitHub repository, and use the settings below. Select the same region as the Render database.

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
| DATABASE_URL | The database's internal connection URL |
| PAYSTACK_SECRET_KEY | Your Paystack test secret key for this review deployment |
| PAYSTACK_WEBHOOK_SECRET | Set only if your Paystack webhook has a separate signing secret |
| PASS_PRICE_KOBO | Optional. The current default, 10000, is ₦100 |
| PUBLIC_ORIGIN | Optional. Set this to your verified HTTPS custom domain if you later add one |

Render supplies PORT and RENDER_EXTERNAL_URL. SpotKick uses the latter for the checkout return URL when PUBLIC_ORIGIN is unset. Keep the database URL and Paystack secrets in Render's dashboard.

## 3. Connect Paystack and run the review

1. Open the Render service's HTTPS URL. Then open its /health endpoint and expect **{"ok":true}**.
2. In the Paystack dashboard, choose **Test** and set the webhook URL to the Render service's HTTPS URL followed by **/api/paystack/webhook**. Use the exact URL shown by Render. The webhook goes to the Render server.
3. Create two accounts in separate browser sessions. Deposit test funds for each player. Buy a pass as the inviter, share an invite, and play a full match. Confirm that the winner's wallet receives the pot and that a draw returns both stakes. Request a test withdrawal and check its status in Transactions.
4. If a completed payment still shows pending, use **Check status** under Transactions and inspect the webhook delivery in Paystack and the service logs in Render.

Render's free Web Service can take about a minute to wake after 15 minutes idle. Free Render Postgres expires after 30 days and has no backups. Use this setup for review with test balances. The free database is unsuitable for holding a live wallet ledger.

[Render free services](https://render.com/docs/free) · [Render Web Services](https://render.com/docs/web-services) · [Paystack webhook setup](https://paystack.com/docs/v2/developer-tools/integration/webhooks)
