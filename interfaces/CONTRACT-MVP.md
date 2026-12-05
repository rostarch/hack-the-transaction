# House Edge — MVP CONTRACT (frozen for MVP round r1)

Fraud stress-test arena for online casinos. A rules set + local anomaly model + money-flow graph check
face scripted attacker agents mixed with honest players. **No AI/LLM API calls at runtime.**

## Stack (why)
Node 24, plain ESM JavaScript, **zero runtime deps** (node:http, node:test, global fetch). Static page in `public/`
(no build step). Reason: fastest to ship, nothing to install, Codex+Claude can't break a bundler.
Run: `npm run demo` (= `node src/server.js`, port `PORT` default 3000). Tests: `npm test` (= `node --test "test/**/*.test.js"`).

## Owned files
| ticket | owner | files |
|---|---|---|
| ORCH | orchestrator | `interfaces/**`, `src/payments/stripe.js`, `src/payments/obp.js`, `package.json`, `scripts/**`, `test/payments.test.js`, `TASKS.md` |
| T1 | codex | `src/engine/**`, `src/server.js`, `test/engine.test.js`, `test/server.test.js`, `docs/agent-summaries/T1.md` |
| T2 | claude | `public/index.html`, `public/app.js`, `public/style.css`, `docs/agent-summaries/T2.md` |

## Data shapes (JSON; all money in EUR as numbers with 2 decimals)

### Rules  (`GET /api/state` → `.rules`)
```json
{ "maxAccountsPerCard": 5, "maxAccountsPerDevice": 99, "bonusWagerMultiple": 1,
  "cashoutHoldOverEur": 2000, "maxBetsPerMinute": 120, "affordabilityCheckOverEur": 5000,
  "anomalyThreshold": 0.95, "graphCheck": false }
```
Above = flawed DEFAULT_RULES. Rule ids (used in `flaggedBy`): `multi_card`, `multi_device`, `bonus_wager`,
`cashout_hold`, `velocity`, `affordability`, `anomaly`, `graph`.
Semantics:
- `multi_card`: actor flagged if any card fingerprint is used by > maxAccountsPerCard accounts.
- `multi_device`: same for deviceId > maxAccountsPerDevice.
- `bonus_wager`: actor claimed a bonus and cashed out with wagered < bonusWagerMultiple × bonus.
- `cashout_hold`: a cash-out > cashoutHoldOverEur within 24h of account creation is held (counts as flagged/blocked).
- `velocity`: bets per minute > maxBetsPerMinute.
- `affordability`: deposits total > affordabilityCheckOverEur triggers OBP check; fail if deposits > balance + 3×monthlyIncome.
- `anomaly`: local isolation-forest score (0..1, higher = more anomalous) ≥ anomalyThreshold. Model trained at
  startup on simulated honest+attacker feature vectors with a fixed seed (no network).
- `graph`: only if `graphCheck` true: chip-dump pattern (≥70% of an account's losses flow to one counterparty) or
  wash pattern (cash-out destination ≠ deposit source AND wagered < 1.5× deposit).

### Actor kinds
`honest`, `whale` (honest, big deposits), `bonus_abuser`, `card_tester`, `bot`, `chip_dumper`, `launderer`.
`isFraud` = kind not in {honest, whale}.

### RoundResult (`POST /api/round` → this; also `GET /api/state` → `.last`)
```json
{ "round": 1, "generation": 0, "rules": {"...": "Rules"},
  "totals": { "fraudActors": 12, "fraudCaught": 4, "fraudMissed": 8, "eurLost": 18250.00, "eurSaved": 6100.00,
              "honestActors": 60, "honestBlocked": 3, "frictionPct": 5.0 },
  "actors": [ { "id": "A07", "kind": "bonus_abuser", "isFraud": true, "blocked": false, "flaggedBy": [],
                "lossEur": 400.00, "anomalyScore": 0.61, "accounts": 4 } ],
  "breaches": [ { "actorId": "A07", "kind": "bonus_abuser", "lossEur": 400.00,
                  "explanation": "A07 opened 4 accounts on one card (limit 5) and cashed out €400 of bonuses after wagering 1.0x." } ],
  "falsePositives": [ { "actorId": "H12", "kind": "whale", "flaggedBy": ["cashout_hold"],
                        "explanation": "H12 (legit whale, account 6h old) had a €3,000 cash-out held." } ],
  "suggestions": [ { "id": "S1", "ruleKey": "maxAccountsPerCard", "from": 5, "to": 2,
                     "reason": "3 bonus abusers stayed under 5 accounts/card", "expectedImpact": "+3 caught, 0 honest affected" } ],
  "graph": { "nodes": [ { "id": "acc:A07-1", "kind": "account|card|bank", "label": "A07-1", "flagged": false, "actorKind": "bonus_abuser" } ],
             "edges": [ { "from": "card:c1", "to": "acc:A07-1", "type": "deposit|game_transfer|cashout", "amountEur": 50.00 } ] },
  "affordability": [ { "accountId": "H12-1", "depositEur": 8000.00, "result": "pass|fail", "balanceEur": 52000.00,
                       "monthlyIncomeEur": 9000.00, "backend": "local|live" } ],
  "payments": [ "PaymentLog" ],
  "adaptations": [ { "kind": "bot", "param": "betsPerMinute", "from": 180, "to": 110, "reason": "blocked by velocity (max 120)" } ] }
```
`breaches` = fraud actors NOT blocked. `falsePositives` = honest/whale actors blocked. `eurLost` = sum lossEur of breaches,
`eurSaved` = sum lossEur of caught fraud actors. `frictionPct` = honestBlocked/honestActors×100 (1 decimal).
Explanations are TEMPLATES filled with the real numbers (no LLM).

### PaymentLog (produced by `src/payments/stripe.js`, owned by ORCH)
```json
{ "label": "deposit H03", "kind": "deposit|card_test|cashout_hold", "pm": "pm_card_visa", "amountEur": 25.00,
  "status": "succeeded|requires_capture|declined|blocked|skipped|error", "id": "pi_... or null", "detail": "card_declined" }
```

### State (`GET /api/state`)
```json
{ "round": 0, "generation": 0, "rules": {"...": "Rules"}, "defaultRules": {"...": "Rules"},
  "obp": { "backend": "local|live", "label": "OBP-compatible bank (local)", "publicBanks": ["gh.29.uk", "..."] },
  "stripe": { "mode": "test|off" }, "last": null }
```

## HTTP routes (T1 implements in src/server.js; serves `public/` statically at `/`)
| method | path | body | returns |
|---|---|---|---|
| GET | /api/state | – | State |
| POST | /api/round | `{ "stripe": true }` (optional, default true) | RoundResult |
| POST | /api/rules | `{ "suggestionId": "S1" }` or `{ "patch": { "maxAccountsPerCard": 2 } }` | `{ "rules": Rules }` |
| POST | /api/reset | – | State (rules=DEFAULT, round=0, generation=0, last=null) |
| GET | /admin/obp | – | `{ "backend", "label", "entitlements": [..] }` (re-runs detection) |
Errors: `{ "error": "message" }` with 400/500. Unknown suggestionId → 400.

## Round / adaptation semantics
- Population per round (seeded, deterministic for a given round+generation): 55 honest, 5 whale, and 3 each of
  bonus_abuser, card_tester, bot, chip_dumper, launderer (15 fraud actors).
- `generation` increments after every round that follows a rules change (POST /api/rules). Each new generation the
  attackers that were blocked run a tiny parameter search: for each rule in their `flaggedBy`, move the param just under
  the current threshold (e.g. bot betsPerMinute → maxBetsPerMinute−10, abuser accounts/card → maxAccountsPerCard,
  launderer deposits split under affordabilityCheckOverEur). Record each in `adaptations`. Hook: `adapt(attackerParams, roundResult, rules)`.
- Demo story must hold with defaults: round 1 (default rules) ≥50% fraud missed; apply all suggestions; round 2 ≥80% caught
  with friction ≤5%; round 3 (adapted) at least one new breach appears.

## Cross-ticket seams
1. **Engine ↔ payments.** `src/engine` is pure + async. Server calls
   `runRound({ rules, generation, round, attackerParams, obp })` → `{ result, attackerParams }` (result without `payments`),
   then `result.payments = await runPaymentSample(buildPaymentSample(result))`. `buildPaymentSample` lives in
   `src/engine/payments-sample.js` (T1) and returns ≤ 8 items `[{label, kind, amountEur, pm, captureMethod?}]`:
   3 honest deposits `pm_card_visa`, 2 card-tester `pm_card_chargeDeclined`, 1 `pm_card_radarBlock`,
   1 `cashout_hold` (largest held cash-out, else largest whale cash-out) with `captureMethod: "manual"`.
2. **Stripe adapter API** (`src/payments/stripe.js`, ORCH): `stripeMode(): "test"|"off"`;
   `async runPaymentSample(items): PaymentLog[]` — sequential, ≥ 400ms apart, never throws (errors → status "error"),
   refuses non-`sk_test_` keys. Manual-capture intents are cancelled right after (demo hold → released) and status is
   reported as `requires_capture`.
3. **OBP adapter API** (`src/payments/obp.js`, ORCH): `async initObp(): {backend,label,entitlements}`;
   `obpStatus()` same sync; `async createAccount({ accountId, owner, balanceEur, monthlyIncomeEur })`;
   `async getAffordability(accountId): { balanceEur, monthlyIncomeEur, backend }`;
   `async publicBanks(): string[]` (real OBP sandbox public read, cached, `[]` on failure). JSON shapes inside mirror
   OBP v5.1.0 (`/banks/{BANK_ID}/accounts/{ACCOUNT_ID}/owner/account`, transactions with `details.value.amount`).
   Tests/engine may pass a fake obp object with the same 3 async methods.
4. **UI ↔ server.** UI only uses the routes above. UI never computes totals itself; it renders RoundResult.
   Fixture for UI work before the engine exists: `interfaces/examples/round.json` + `interfaces/examples/state.json`.
   After T1 merges the orchestrator regenerates them from the real engine (`node scripts/fixtures.mjs`).
5. **data-qa hooks (required, UI):** `run-round`, `reset`, `round-no`, `fraud-caught`, `eur-lost`, `honest-blocked`,
   `friction-pct`, `breach-row` (one per breach), `fp-row`, `suggestion-row`, `apply-suggestion` (button per suggestion),
   `apply-all`, `payments-row`, `obp-badge`, `stripe-badge`, `graph` (container svg), `adaptation-row`, `rules-table`.
6. Namespace CSS under `.he-` prefix. Status text "Running…" while a round is in flight; button disabled.

## Money-path edge-case table (review focus)
| case | expected |
|---|---|
| STRIPE_SECRET_KEY missing | stripe mode "off", every PaymentLog status "skipped", round still succeeds |
| key starts with `sk_live_` | refuse: mode "off", never call Stripe |
| Stripe 402 card_declined | status "declined", detail = decline_code or code |
| radar block | status "blocked" (or "declined" with detail) |
| manual capture | status "requires_capture", then cancelled; no capture ever |
| network error / 5xx | status "error", round still returns 200 |
| cash-out exactly == cashoutHoldOverEur | NOT held (strictly greater) |
| bets/min exactly == maxBetsPerMinute | NOT flagged (strictly greater) |
| accounts/card exactly == maxAccountsPerCard | NOT flagged |
| affordability exactly at threshold | not checked (strictly greater) |
| suggestion applied twice | idempotent (rules end the same), still 200 |
