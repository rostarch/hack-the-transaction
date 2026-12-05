# House Edge · 4:40 demo

## Set up

Start `npm run demo -- --hands 80` with seed 7 and open `/` at the top. Rehearse until Marco's hold appears and have that run ready for the catch. Keep the Stripe test Dashboard and the signed-in OBP sandbox Explorer in neighboring tabs. Check `/admin/payments` and `/admin/obp/proof` for the run's evidence and save screenshots for offline use.

## Run of show

| Time | Screen cue | Say |
| --- | --- | --- |
| 0:00–0:35 · 1. Hook | Start at the intro on `/`. Scroll to the table after the question. | “A player asks to cash out. The payment looks ordinary. Would you release it? Let's watch what happened at the table.” |
| 0:35–0:55 · 2a. Table | Let the audience look at the seats, then point to Marco. | “One of these players isn't human. That's Marco. A separate program plays his hands through the public API.” |
| 0:55–1:25 · 2b. Bet chart | Trace cold hands and then the hottest hands in the bet versus deck-heat chart. | “These bars are Marco's bets. When the remaining cards favor the player, he bets more. Look where the biggest bets land.” |
| 1:25–2:05 · 2c. Signals and meter | Point to accuracy, decision timing, then the meter crossing 85. | “The simulated crowd gets about 10 to 18 percent of decisions wrong. Marco plays close to the book and responds at unusually even intervals. The score rises as we see more hands.” |
| 2:05–2:35 · 3a. Held cash-out | Scroll to the catch. Show the held amount and the destination bank. | “The score crossed 85 before Marco asked to cash out. He chose a different bank for the payout. The casino held the request.” |
| 2:35–3:05 · 3b. Stripe proof | Switch to Stripe test Payments. Filter to **Uncaptured**, open Marco's PaymentIntent, then show his Radar list entry. | “Here is the test authorization in Stripe. It stayed uncaptured. The hold reason is on the payment, and Marco's email is on our Radar list.” |
| 3:05–3:35 · 3c. Bank trail | Show the operating account, then the Lumen wallet. Match the time and amount to the app. | “The deposit reached the casino's sandbox operating account. Here is the destination wallet. There is no incoming transfer for this cash-out.” |
| 3:35–4:15 · 4. Zoom out | Return to `/` and scroll to Scale. Show the baseline and the same cohort with the suggested rules applied. | “On the same simulated attack cohort, projected exposure falls from €80.8 thousand to €3.2 thousand a month. Friction for honest players is 0.8 percent. The grade goes from E to B.” |
| 4:15–4:40 · 5. Close | Scroll to the close. | “House Edge is a risk layer on top of Stripe. It connects what happened during play to the payout decision. We'd charge per transaction or offer a SaaS subscription.” |

If the meter includes a fast cash-out signal, add “The request followed a big win within one game minute.” Read the live score and amounts where they differ from rehearsal.

## Proof tabs

- **Stripe test Dashboard.** Go to [Payments](https://dashboard.stripe.com/test/payments), filter **Uncaptured**, and open Marco's held cash-out. Substitute the current hold's PaymentIntent ID for `<pi_id>` in `https://dashboard.stripe.com/test/payments/<pi_id>`. Find it in the app's Stripe link or the cash-out record at `/admin/payments`.
- **Stripe Radar.** Open [Radar → Lists](https://dashboard.stripe.com/test/radar/lists), choose **House Edge flagged**, and show Marco's email.
- **Open Bank Project.** Open the [sandbox API Explorer](https://apiexplorer-ii-sandbox.openbankproject.com/) from the [sandbox portal](https://apisandbox.openbankproject.com/). Sign in and run **Get Transactions for Account** with the `owner` view. Use these sandbox request URLs:
  - Casino operating account — `https://apisandbox.openbankproject.com/obp/v3.0.0/banks/houseedge01/accounts/cd11e9a1-c490-4ee3-bb25-22d93a2b9c94/owner/transactions?limit=8&sort_direction=DESC`
  - Lumen wallet — `https://apisandbox.openbankproject.com/obp/v3.0.0/banks/lumenneo01/accounts/<LUMEN_WALLET_ACCOUNT_ID>/owner/transactions?limit=8&sort_direction=DESC`

The operating account ID above is the live one (`House Edge Casino — operating`, read from `/admin/obp/proof` at 14:33). For `<LUMEN_WALLET_ACCOUNT_ID>`, run the authenticated Explorer request `https://apisandbox.openbankproject.com/obp/v5.1.0/banks/lumenneo01/accounts-held` and find the ID labeled `marco_92 — Lumen e-wallet`. The held payout skips wallet creation. If the demo sandbox has no pre-existing wallet, show the held destination in the app and the operating account read-back. If a wallet exists, check the transaction window for the held request before presenting.

If a sandbox tab is unavailable during the demo, show the rehearsal capture and identify it as such.

## Technical excellence (45s, in the close)

| Point | Spoken line |
|---|---|
| 1. Acts before the money moves | “Detection runs live on the event stream and acts at the payment layer before the money moves: Marco's cash-out is an uncaptured Stripe PaymentIntent, not a refund we chase later.” |
| 2. Self red-team | “We red-team ourselves. Marco is a real card-counting bot running as his own process, and the Scale run throws hundreds of attack variants at the rules and tunes fraud against friction: grade E to B at 0.8% honest friction.” |
| 3. Explainable scoring | “Every score is explainable and weighted by sample size, with plain-English reasons, so a compliance team can audit why a payout was held.” |
| 4. Real rails, nothing mocked | “Real rails, nothing mocked: Stripe manual capture, Radar value lists and idempotency keys, and the Open Bank Project sandbox with two banks we created, where the cross-bank cash-out is cut off.” |
| Bonus | “And we built it in a day, with Claude and Codex working in parallel.” |

### Q&A prep

- **Why not ML?** “Rules are auditable and need no training data on day one. Every hold we make becomes a labelled case, so in phase two those labels train a model that sits next to the rules.”
