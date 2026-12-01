# SpotKick

[Deploy on a free Render Web Service](DEPLOY-RENDER.md).

Run npm install, copy .env.example to .env, and configure a PostgreSQL DATABASE_URL and your Paystack secret key. Run npm start and open http://localhost:3000. The server creates the tables in schema.sql on startup. Run npm test for the isolated payment tests.

In the Paystack dashboard, set the webhook URL for the applicable environment to the public backend URL followed by /api/paystack/webhook. Use the signing secret for that environment if the dashboard supplies one separately. Set PUBLIC_ORIGIN to the public browser origin. The secret must only be set on the backend. Its prefix selects the Paystack environment and the matching ledger records.

Review flow

1. Sign in as two players in separate browser sessions. Each player makes a deposit through Paystack Checkout and checks the result under Transactions.
2. The inviter buys a 24-hour pass and creates a staked challenge. The invited player confirms the displayed stake and joins. The match locks each stake by debiting the two wallets.
3. Play ten kicks. The winner receives a wallet credit for the pot, or both wallets get their stakes back on a draw. This model settles draws inside the wallet. It does not refund the original deposits to a bank or card.
4. Request a manual withdrawal to a Nigerian bank account. Track pending and final statuses under Transactions. Paystack can require approval or OTP from the merchant.

The same Node service serves the UI and API, so it can run as one Render web service wired to PostgreSQL. A Vercel frontend split needs an API origin and matching CORS configuration. The first gameplay implementation uses polling. WebSockets and mobile performance measurements are still pending.

This build needs a database-backed browser run and Paystack sandbox verification. Before going live, review account verification, deposit disputes, withdrawal destination controls, and recovery of transfers that were queued but not submitted. Waiting challenges can be cancelled by the inviter. Expiry and handling for abandoned active matches are pending.
