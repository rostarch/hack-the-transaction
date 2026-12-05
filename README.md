# House Edge — fraud stress-test arena for online casinos (MVP)

## Quickstart
```bash
git clone -b house-edge https://github.com/rostarch/hack-the-transaction.git && cd hack-the-transaction
npm install && npm start          # Node ≥ 20, zero runtime dependencies
open http://localhost:3000        # click "Run round" → "Apply all" → "Run round" ×2
```
No keys needed: without them payments are simulated and the bank is the local OBP-compatible stand-in (both labelled in the header).
Optional: `cp .env.example .env` and add `STRIPE_SECRET_KEY=sk_test_…` (test mode only; live keys are refused) and/or OBP credentials.
`scripts/local-obp.sh` boots your own OBP-API in Docker with the needed roles and writes the OBP_* lines into `.env`.

## What it does
A casino's fraud rules face scripted attacker crews (bonus abusers with multi-accounts, card testers, bots, chip dumpers,
wash-through-tables launderers) mixed with 60 honest players incl. whales. Each round reports fraud caught, € lost,
honest players blocked (friction), a template explanation per breach, and suggested rule fixes you apply in one click.
Round after a fix = same attackers vs new rules; the round after that, two crews **adapt** (parameter search against the rule
that caught them) and new breaches appear — the reason for continuous red-teaming.

Detection, no AI APIs at runtime: rules + a seeded pure-JS isolation forest + a money-flow graph check (deposit → game
transfers → cash-out) that catches chip dumping / wash-through that payment-only tools can't see. Affordability checks
are risk-proportionate: only deposits above the threshold trigger an open-banking (OBP) balance/income check.

## Payments & banking
- **Stripe (test mode):** per round ≤ 7 real PaymentIntents: honest deposits (`pm_card_visa`), card-tester declines
  (`pm_card_chargeDeclined`), a Radar block (`pm_card_radarBlock`), and a held cash-out (`capture_method=manual`,
  authorised then released, never captured).
- **OBP:** adapter with a live backend (DirectLogin, creates bank/accounts, seeds salary history via historical transactions,
  reads balance + transactions for affordability) and an OBP-shaped local stand-in. Auto-detected from entitlements at
  startup and on `GET /admin/obp`.

## Layout
`src/engine/*` simulation, rules, detector, graph, suggestions, adaptation · `src/payments/*` Stripe + OBP adapters ·
`src/server.js` HTTP API · `public/*` UI · `interfaces/CONTRACT.md` shared contract · `npm test` unit + route tests.

## Business model
B2B SaaS for online casinos, betting sites, poker rooms and their PSPs: subscription for continuous fraud red-teaming
(attackers adapt every release of your rules), priced per brand / per monthly simulated volume.

## Live casino demo (v2)
`cp .env.example .env` (fill Stripe test key + OBP sandbox creds), `npm install`, `npm run demo` → http://localhost:3000/table.
`npm run demo` starts the casino server and `bots/marco.js` (marco_92, a separate card-counting bot process). Probes:
`/admin/payments` (Stripe + OBP results), `/admin/obp/proof` (read-back from the real OBP sandbox), `/admin/truth` (who is a bot).
