# SpotKick rebuild

This file records the original product plan. For the implemented stack and current deployment steps, see [README.md](README.md) and [DEPLOY.md](DEPLOY.md).

SpotKick is a mobile-first penalty shootout for two friends. One player sets the stake and sends a private link. The other sees the stake and pot before accepting. Each takes five shots. The winner receives the pot and a draw returns each stake. Free practice uses the same match engine.

## What players see

1. **Create challenge.** Choose free practice or a stake, create a room, and share its link.
2. **Accept challenge.** See the stake per player, total pot, and payout rules before confirming. Show when both players are ready.
3. **Play.** Show a full-width goal with six large targets, score, kick count and current role. Both picks stay private until the server resolves the kick. Reconnecting restores the current turn and any locked choice.
4. **See the result.** Show the final score and a distinct pending, paid or refunded state. Offer a rematch with a new invitation. Provisional rule for abandoned matches is a timeout and refund, with the applicable deadline shown before acceptance.

## Deployment and responsiveness

- **Current deployment:** Vercel serves the player-facing static frontend from `frontend/`; Render runs the Node.js and Express API with MongoDB Atlas. In deployed mode, Render has operational API endpoints and no player-facing pages. Locally, the Node service can serve both frontend and API. The current browser implementation uses polling; it does not use Vite, TypeScript, PostgreSQL, or WebSockets.
- Keep the stadium artwork compressed and responsive. Use CSS for shot and save animation with reduced-motion support. Load controls and scoreboard immediately. The server sends compact events after committed state changes, and clients recover missed events by retrieving a fresh match snapshot.
- Set initial release targets of p75 LCP under 2.5 seconds on a mid-range Android phone over mobile data and p95 pick acknowledgment under 500 ms on warmed infrastructure. Measure from Nigeria where possible. Benchmark candidate backend regions before selecting one. Render's free web service sleeps after inactivity, so budget an always-on instance for a public launch that needs fast first connections.

## Build order

1. **Complete the two-phone match.** Start a clean project with no AppDeploy dependencies. Implement invites, server-owned turns and scores, persistent rooms, mobile gameplay, reconnect and results. Verify the full game on two independent devices, including draws, refreshes and simultaneous picks. Prepare Vercel build settings and a Render Blueprint when the code exists.
2. **Add the wager and payout flow.** Keep money in integer kobo. Record both confirmed stakes before starting a cash match. Use signed payment webhooks, unique settlement records and retry-safe payouts and refunds. Reconcile gateway records and show pending or failed settlements explicitly. Verify duplicate and delayed webhooks, abandoned matches and payout failures in the gateway sandbox. Confirm that the host permits this exact model, that launch jurisdictions are covered, and that the gateway has enabled collection and payouts before accepting real money.
3. **Add the 24-hour pass.** Proposed first monetization option is a one-off inviter pass, with the clock starting at confirmed payment. The invited player can join without buying a second pass. Expiry stops the buyer from opening a new covered challenge and lets ongoing matches finish. Free practice stays open. Keep ads and ad-free subscriptions out of the first release to measure pass demand separately.

## Hosting references

- [Render acceptable use](https://render.com/acceptable-use) and [free-tier behavior](https://render.com/docs/free)
- [Vercel acceptable use](https://vercel.com/legal/acceptable-use-policy) and [fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines)
- Published policies do not establish that either provider has approved SpotKick's specific cash-wager model. Confirm the intended use and plan with each provider before paying for launch infrastructure.
