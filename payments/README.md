# Paystack integration

The server-only adapter calls Paystack Transaction Initialize and Verify for individual stakes and board passes, Transfer Recipient and Transfer for winner payouts, and Refund for draws and cancellations. The backend infers the Paystack environment from the secret-key prefix. There is no separate mode setting.

Run the isolated tests with `node --test payments/paystack.test.mjs`.

The adapter takes trusted order records and is intended to run behind authenticated routes. The launch path needs durable order and settlement records, webhook handlers that validate the raw request before parsing, and a worker that reconciles ambiguous results before releasing or refunding money. A callback only prompts server verification. It never marks an order paid. Store settlement jobs atomically with the final match result. Use the original deterministic transfer reference on retry. Reconcile an ambiguous refund with Paystack before another refund is submitted. Use integer kobo throughout.

The match and checkout UI, database, webhook routes and settlement worker still need to be connected before this can be exercised as an app. The tests use mocked HTTP. Supply the Paystack test secret only in the backend environment when linking the sandbox.

[Paystack transactions](https://paystack.com/docs/api/transaction/) · [Paystack transfers](https://paystack.com/docs/transfers/single-transfers/) · [Paystack webhooks](https://paystack.com/docs/v2/developer-tools/integration/webhooks)
