# SpotKick

SpotKick is a product of [S. B. Ibhadode Technologies](https://sbi.globalcreest.com/).

[Deploy the public game on Vercel with the API on Render](DEPLOY.md).

Run npm install, then npm start. Open http://localhost:3000 for practice. The browser caches the game after the first successful visit on localhost or HTTPS. For online play and wallet operations, copy .env.example to .env and configure a MongoDB replica-set MONGODB_URI and your Paystack secret key. The server creates MongoDB indexes on startup. Wallet and match transactions require a replica set, such as Atlas. Run npm test for the isolated payment tests.

In the Paystack dashboard, set the webhook URL for the applicable environment to the public backend URL followed by /api/paystack/webhook. Use the signing secret for that environment if the dashboard supplies one separately. Set PUBLIC_ORIGIN to the public browser origin. The secret must only be set on the backend. Its prefix selects the Paystack environment and the matching ledger records.

Review flow

1. Sign in as two players in separate browser sessions. Each player makes a deposit through Paystack Checkout and checks the result under Transactions.
2. Each player buys a 24-hour pass before staking. The inviter creates a challenge and the invited player confirms the displayed stake. Free challenges need no pass. The match locks each stake by debiting the two wallets.
3. Play ten kicks. The winner receives a wallet credit for the pot, or both wallets get their stakes back on a draw. This model settles draws inside the wallet. It does not refund the original deposits to a bank or card.
4. Request a manual withdrawal to a Nigerian bank account. Track pending and final statuses under Transactions. Paystack can require approval or OTP from the merchant.

Locally, the Node service serves both the UI and API. In the deployment, Vercel serves the player-facing game pages and Render serves operational API endpoints; Render does not host or redirect to the game. The frontend uses polling. WebSockets and mobile performance measurements are still pending.

This build needs a database-backed browser run and Paystack sandbox verification. Before going live, review account verification, deposit disputes, withdrawal destination controls, and recovery of transfers that were queued but not submitted. Waiting challenges can be cancelled by the inviter. Expiry and handling for abandoned active matches are pending.
