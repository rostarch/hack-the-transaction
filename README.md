# House Edge

House Edge is a fraud stress-test arena for online casinos. Our bots attack the money path from deposit → play → cash-out. We show where it leaks and hand back the fixes.

## What you see

Watch four blackjack tables fill with a seeded crowd. Pick out `marco_92`, then zoom in to see how his bets change with deck heat. Follow the evidence from his first deposit to the cash-out hold, inspect the Stripe and bank records, and replay a larger attack cohort with the suggested controls enabled. The seeded Scale demo moves from grade E to B and shows projected exposure, honest-player friction, and ROI.

## Architecture

```text
marco_92 (separate process) <-- public HTTP + SSE --> blackjack engine
judge's phone (/join)       <-- public HTTP + SSE -->   |  four tables + seeded crowd
                                                       +--> event stream --> detector
                                                       |                    |
                                                       |                    v
                                                       |           Floor / Table / Journey
                                                       +--> payments --> Stripe test / OBP
                                            Scale view <--> seeded arena + rule replay
```

- **Casino.** The server deals and settles blackjack on four tables by default, with independently seeded shoes and a simulated crowd. Marco counts publicly revealed cards and plays through the same HTTP and SSE interfaces as a phone player.
- **Detector.** It reads the casino event stream alone. It estimates deck heat from revealed cards and weighs bet sizing, strategy accuracy, timing, deposits, and payout destination by the amount of evidence available. The score comes with plain-English reasons. A hold-level cash-out triggers the payment hold policy.
- **Scale.** A separate seeded arena tests bonus abuse, card testing, bots, chip dumping, and laundering against configurable rules. It replays the same cohort after applying fixes and produces a printable report.

## Payments

- **Stripe test mode.** The adapter creates Customers and tags PaymentIntents with the player, table, risk score, and signals. A cash-out is represented by a manual-capture test PaymentIntent. A held one stays uncaptured, with the description “Held by House Edge: …”. The adapter adds flagged emails to the “House Edge flagged” Radar value list when available. It uses idempotency keys for PaymentIntent creation and capture, queues Stripe payment work, and throttles crowd deposits.
- **Open Bank Project.** The public sandbox uses `houseedge01` as the casino bank and `lumenneo01` as the second bank. Setup uses self-granted sandbox bank roles. Deposits are recorded as historical transactions into the casino operating account. Approved cross-bank cash-outs use `SANDBOX_TAN` transfers in tranches of at most €999 because the sandbox challenges transfers from €1,000 and requires a separate checker. Held cash-outs are never sent. A local stand-in supplies labeled records when the sandbox is unavailable.

## Run it

With Node.js 22 or later, from the repository root:

```bash
npm install
cp .env.example .env
npm run demo -- --hands 80
```

Open [the floor](http://localhost:3000). `npm run demo` starts the server and Marco as separate processes. For sandbox evidence, set `STRIPE_SECRET_KEY` to a test key and fill the `OBP_*` entries in `.env` from `.env.example`. With credentials omitted, the game runs with simulated Stripe activity and local OBP records.

- Floor keys include **F** for Floor, **T** for the top suspect, **W** for watched players, and **1 / 2 / 3** for 1× / 10× / 50×. The [presenter script](docs/DEMO-SCRIPT.md) includes **→ / ←** bindings for the integrated v2.3 manual steps.
- For a judge's phone, use a QR code pointing to `http://<demo-host>:3000/join`, with the host reachable from the phone. The judge joins Salon Privé, auto-bets €10, and taps Hit or Stand.
- Use `npm test` for the test suite. On the integrated demo build, run `node scripts/e2e-demo-check.js` for the end-to-end check.

## What's real

The blackjack engine, independent Marco process, event-based detector, and hold decision all run live. With sandbox access, Stripe and OBP return actual test PaymentIntent and transaction records. The Stripe cash-out authorization is a test artifact that represents a hold. The crowd, wagers, and Scale attack cohort are simulated. Monthly exposure and ROI are projections from the seeded scenario.

## Team

House Edge hackathon team · blackjack and bot simulation, fraud detection and rule replay, payments and banking integrations, and demo experience.
