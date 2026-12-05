# House Edge — CONTRACT v2 (live casino demo). Orchestrator-owned; agents never edit.

One single-page live demo: a real blackjack casino (server), a simulated human crowd, and **marco_92**, a card-counting
bot running as a SEPARATE process that only uses the public HTTP API + SSE. Later chunks add the detector (reads only
the event stream), the luxury floor UI, Stripe holds and the scale view. The MVP arena (src/engine/**) is kept for
the chunk-4 scale view; its routes move under `/api/arena/*`. Zero runtime deps, Node >= 20, plain ESM.

## Files / owners
| ticket | owner | files |
|---|---|---|
| ORCH | orchestrator | `interfaces/**`, `src/payments/**`, `src/env.js`, `package.json`, `scripts/**`, `test/payments.test.js`, `TASKS.md`, `README.md`, `.env.example` |
| C1 | codex | `src/casino/**`, `src/server.js`, `public/table.html`, `test/casino.test.js`, `test/server.test.js`, `docs/agent-summaries/C1.md` |
| C2 | codex | `bots/**`, `test/marco.test.js`, `docs/agent-summaries/C2.md` |
| (later) C3 UI | claude | `public/index.html`, `public/app.js`, `public/style.css`, `public/assets/**` |
| (later) C3 detector | codex | `src/detector/**` |

## Game rules (src/casino)
- 6 tables, ids `t1`..`t6`, 7 seats each (seat 0..6). Names: t1 "Salon Privé", t2 "Emerald", t3 "Monaco", t4 "Riviera", t5 "Onyx", t6 "Velvet".
- Each table: own 6-deck shoe, own seeded RNG stream (derived from global seed + table id), own tick loop.
- Cut card at 75% penetration (234 of 312 cards). When the cut card is reached the current round finishes, then a
  `shuffle` event and a fresh shoe. One burn card after each shuffle (dealt face-down, not revealed: emits nothing).
- Dealer stands on soft 17 (S17). Blackjack pays 3:2. Dealer peeks for blackjack when upcard is A or 10-value.
- Double on any first two cards; double after split allowed; split once per hand up to 4 hands; split aces get one card each.
  No surrender, no insurance. Min bet 10, max bet 500 (EUR, integers).
- Round phases: `betting` (window `betWindowMs`=6000 game-ms) → `dealing` → `players` (seat order 0..6, each hand
  in turn; per-turn deadline `turnTimeoutMs`=15000 game-ms, timeout = stand) → `dealer` → `settle` → `pause` (2500 game-ms) → next.
  Dealing a card takes `dealMs`=450 game-ms (for animation). A table with no bets idles in `betting` loop.
- **Game clock & speed.** Every duration above is in game-ms. Real delay = gameMs / speed. speed ∈ {1,10,50}.
  `t` on events = game-ms since last reset (monotone, accumulates game time). thinkMs for API players is measured by the
  server as (real ms between the `turn` event and the action request) × speed.
- **Determinism.** Seeded PRNG (mulberry32 or similar). `POST /api/reset {seed}` rebuilds tables, shoes, sim crowd from the seed.
  Same seed ⇒ same shoes and same sim behaviour (modulo API players' timing).

## Players
- Sim crowd: 38 seeded personalities created on reset (src/casino/crowd.js), seated across tables, leaving **2 free
  seats at t1** (Marco and a judge's phone). Personality: name (Italian/European first names + 2 digits, e.g. "giulia_88"),
  avatar color, bankroll, base unit, mistakeRate 0.05–0.15 (deviates from basic strategy at that rate), tilt (after losses
  raises bet ×1.5–3, after wins drifts), think time lognormal (median 1.8–4.0 s, sigma 0.5–0.9, occasional 6–12 s pauses),
  deposits €50–€800 card; sometimes reloads or cashes out & leaves and a new seeded player arrives.
- API players (Marco, phone judge) join via `POST /api/session`.
- Public events NEVER say who is a bot. Ground truth only at `GET /admin/truth`.

## HTTP API (JSON; errors `{error:"code", message}` with 4xx)
| route | body | response |
|---|---|---|
| `POST /api/session` | `{name, depositEur, card?:"pm_card_visa", email?, tableId?:"t1", payout?:{bankId, accountId} \| "other_bank" \| "same_bank"}` | `{token, playerId, tableId, seat, balance, payment}` (payment = Payment object below). 409 `table_full`. |
| `POST /api/bet` | `{amount}` (Bearer token) | `{ok, roundId, balance}`; 409 `not_betting` if table phase ≠ betting; 400 `bad_amount`; 402 `insufficient` |
| `POST /api/action` | `{action:"hit"\|"stand"\|"double"\|"split"}` | `{ok, thinkMs}`; 409 `not_your_turn` / `illegal_action` |
| `POST /api/cashout` | `{amountEur?}` (default whole balance; player leaves the seat) | `{ok, balance, payment}`; 409 `round_in_progress` while the player has a live wager (retry after `settle`) |
| `GET /api/state` | – | Snapshot (below) |
| `GET /api/stream` | – | SSE, `data: <Event JSON>\n\n`; first event `hello` carries the Snapshot. 15s `: ping` comments. |
| `POST /api/reset` | `{seed?:number, speed?:1\|10\|50}` | `{ok, seed, speed}`; emits `reset` then fresh `hello`-equivalent `snapshot` event |
| `POST /api/speed` | `{speed}` | `{ok, speed}` |
| `GET /admin/truth` | – | `{players:[{playerId, name, kind:"sim"\|"api"}]}` (kind "api" = external client; demo reveal) |
| `GET /admin/obp` | – | OBP status (payments adapter) |
| `GET /admin/payments` | – | `{stripe:{mode, account?}, obp:{backend, bankId, ...}, recent:[Payment]}` |
| `/api/arena/state`, `/api/arena/round`, `/api/arena/rules`, `/api/arena/reset` | as MVP CONTRACT-MVP.md `/api/*` | MVP scale view, unchanged behaviour |
Static: `/` → public/index.html (later UI); `/table` → public/table.html (plain proof view, chunk 1).

### Snapshot
```json
{ "seed": 7, "speed": 10, "t": 123456,
  "tables": [{ "id":"t1","name":"Salon Privé","phase":"players","roundId":"t1-r42","minBet":10,"maxBet":500,
     "shoe":{"decks":6,"remaining":180,"dealt":132,"cutAt":234,"shoeId":"t1-s3"},
     "dealer":{"cards":[{"rank":"K","suit":"s"},null],"total":10},
     "turn":{"seat":2,"handIndex":0,"deadlineT":130000} ,
     "seats":[{"seat":0,"playerId":"p_giulia_88","name":"giulia_88","avatar":"#c9a96e","balance":420,
               "hands":[{"cards":[{"rank":"9","suit":"h"},{"rank":"7","suit":"d"}],"bet":25,"total":16,"soft":false,"done":false}]} , null ]}],
  "players": [{"playerId":"p_giulia_88","name":"giulia_88","tableId":"t1","seat":0,"balance":420,"deposited":500,"cashedOut":0,"handsPlayed":31,"avatar":"#c9a96e","joinedT":0}],
  "totals": {"ggr": 312.5, "deposits": 14200, "cashouts": 1800, "handsPlayed": 812, "activePlayers": 39} }
```
Card: `{rank:"A"|"2".."10"|"J"|"Q"|"K", suit:"s"|"h"|"d"|"c"}`; `null` = face-down.

### Event envelope (SSE + in-process bus `casino.on('event', fn)`)
`{ "seq": 1012, "t": 123456, "type": "...", "tableId": "t1"|null, "data": {...} }`

| type | data |
|---|---|
| `hello` / `snapshot` | Snapshot |
| `reset` | `{seed, speed}` |
| `speed` | `{speed}` |
| `shuffle` | `{shoeId, decks:6, cutAt:234}` — counters reset running count to 0 |
| `round_start` | `{roundId, betWindowMs, closesT, seats:[{seat, playerId}]}` (phase = betting) |
| `bet` | `{roundId, playerId, seat, amount, balance}` |
| `card` | `{roundId, to:"dealer"\|playerId, seat:null\|n, handIndex, card:Card\|null, faceUp, total, soft, shoe:{remaining, dealt}}` |
| `hole_reveal` | `{roundId, card}` (dealer hole card; counters count it now) |
| `turn` | `{roundId, playerId, seat, handIndex, total, soft, pair:boolean, canDouble, canSplit, dealerUp:Card, deadlineT}` |
| `decision` | `{roundId, playerId, seat, handIndex, action, thinkMs, total, soft, dealerUp:Card, timedOut:boolean}` |
| `dealer_done` | `{roundId, total, bust, blackjack}` |
| `settle` | `{roundId, results:[{playerId, seat, handIndex, bet, outcome:"win"\|"lose"\|"push"\|"blackjack"\|"bust", net, balance}]}` |
| `player_join` | `{playerId, name, seat, avatar, balance}` |
| `player_leave` | `{playerId, seat, reason:"cashout"\|"broke"\|"reset"}` |
| `payment` | Payment |

### Payment (from src/payments/index.js; server emits it as `payment` event, never blocks a table loop)
```json
{ "id":"pay_...", "playerId":"p_marco_92", "kind":"deposit"|"cashout", "amountEur":2500, "method":"card"|"bank",
  "status":"succeeded"|"requires_capture"|"held"|"declined"|"blocked"|"simulated"|"error", "t":123,
  "stripe": {"mode":"test"|"off", "paymentIntentId":"pi_...", "customerId":"cus_...", "dashboardUrl":"https://dashboard.stripe.com/test/payments/pi_..."} | null,
  "obp": {"backend":"sandbox"|"self-hosted"|"local", "bankId":"houseedge01", "accountId":"...", "counterpartyBankId":"...", "transactionId":"..."} | null,
  "detail": "short human text" }
```
Payments module API (ORCH implements; server just calls): `import * as payments from './payments/index.js'`
- `await payments.init()` (never throws)
- `payments.deposit({playerId, name, email?, amountEur, card?, tableId, risk_score?, signals?}) → Promise<Payment>`
- `payments.cashout({playerId, name, amountEur, tableId, payout?, risk_score?, signals?, hold?:{reason, risk}}) → Promise<Payment>`
- `payments.status() → object` (for /admin/payments). `payments.reset()` on game reset.
- Server passes `{sim:true}` for crowd players; payments may batch/throttle/simulate those (they still return a Payment).
Never throws; Stripe off ⇒ status "simulated".

## v2.1 — Detector + suspicion (chunk 3)
Detector (`src/detector/**`, C3D) subscribes to the casino event bus only (never `/admin/truth`, never `kind`), and
publishes on the same stream. Casino knows what a real casino knows: dealt cards, bets, decisions + thinkMs, payments,
and each player's registered payout bank → `player_join.data.payoutBankId` (new field; "houseedge01" same bank as card,
"lumenneo01" for other_bank) and snapshot `players[].payoutBankId`.

New events:
| type | data |
|---|---|
| `suspicion` | `{playerId, name, tableId, seat, score:0..100, level:"calm"\|"watch"\|"review"\|"hold", hands, reasons:[{id, label, detail, strength:0..1}], history:[score...last 40]}` emitted after each `settle` for players at that table whose score moved ≥1 or level changed (and on payment events for that player) |
| `alert` | `{playerId, name, tableId, from, to:level, score, hands, headline}` when a player's level goes up, e.g. headline "marco_92 moved to REVIEW: bets big only when the deck favours him" |
| `hold` | `{playerId, name, tableId, amountEur, risk, reason, payment}` when a cash-out is held |
Levels: calm <40, watch 40–69, review 70–84, hold ≥85. Reason ids and plain labels:
- `bet_count` "Bets big only when the deck favours him" (corr. of bet units vs detector's own Hi-Lo true count)
- `accuracy` "Plays like a textbook: 99% perfect" (vs crowd median, e.g. "typical player 88%")
- `timing` "Reacts like a metronome" (think-time spread vs crowd)
- `fast_cashout` "Requests a cash-out soon after a big win" (cash-out payment observed within 60 game seconds of a net round win of at least €500)
- `payout_bank` "Cashes out to a different bank than he paid from"
Evidence is weighted by sample size (n/(n+k)), so scores rise gradually; with <15 hands nothing exceeds watch.
`GET /api/suspicion` → `{players:{[playerId]: <suspicion data>}, alerts:[last 30 alert data], holds:[...]}`; snapshot also gets `suspicion` (same players map).
Cash-out policy: when a player at level `hold` cashes out, casino calls `payments.cashout({..., hold:{reason, risk}})`
(status "held": balance debited, money not released) and `payments.flag({email, reason})`, then emits `hold`.

## v2.2 — Journey, Scale, Presenter, Phone join (chunk 4, parallel)
- `GET /api/journey[/:playerId]` (default = highest suspicion score, else marco_92) → see `interfaces/examples/journey.json`.
  `steps[]` ordered by t: kind `deposit` | `signal` (first time a reason exceeds strength .5, with hand index) | `level` (watch/review/hold crossings) |
  `cashout` | `hold`. Payment steps carry `stripe {paymentIntentId, dashboardUrl}` and `obp {backend, bankId, counterpartyBankId, transactionIds}`.
- `POST /api/scale/run {hands?:300, seed?, rules?}` → `{rules, exposureEurMonth, grade:"A".."F", fraudBlockedPct, frictionPct, byAttacker:[{type,label,attempts,caught,leakedEur}],
  curve:[{threshold, fraudBlockedPct, frictionPct, exposureEurMonth}] (for the fraud-vs-friction slider), suggestions:[{id,title,detail,rulePatch,savesEurMonth}]}`
  built on the MVP arena engine (src/engine/**), deterministic per seed. `POST /api/scale/apply {suggestionId|"all"}` → `{before, after, roiPct, monthlyCostEur}`.
  `GET /api/scale/report` → printable HTML red-team report (text/html; Content-Disposition inline).
- `GET /api/presenter` → `{act:"floor"|"table"|"journey"|"scale", playerId|null}`; `POST /api/presenter {act, playerId?}` sets it and broadcasts SSE `presenter` event (same data). UI follows it.
- `/join` → public/join.html: phone page. Name → `POST /api/session {name, depositEur:100, tableId:"t1"}` → seat; listens to SSE; bets €10 on `round_start`; Hit/Stand buttons on own `turn`; shows own cards + dealer cards; Leave = cashout.

## v2.3 — Manual presenter steps (never timed)
Steps (ordered): `floor_calm`, `marco_flagged`, `table`, `journey_deposit`, `journey_signals` (sub-steps: one per signal), `journey_hold`, `stripe_hold`, `obp_trail`, `scale`, `scale_fixed`.
`GET /api/presenter` → `{index, step, act:"floor"|"table"|"journey"|"scale", sub, playerId, total}`. `POST /api/presenter/next` / `POST /api/presenter/prev` move one step (journey_signals
advances `sub` through the journey's signal steps before moving on), `POST /api/presenter {index|step|act, playerId?}` jumps. Every change broadcasts SSE `presenter` with the same object.
playerId defaults to the most suspicious player (else marco_92). Reset (`/api/reset`) sets index 0. Nothing advances on a timer.

## v2.5 — Detector lab (continuous auto-tuning arms race)  [backend: src/lab, ticket C14]
Background loop (deterministic seed, one round every ~1.5 s wall time; starts with the server unless `LAB=off`). Each round runs a fast OFFLINE simulation (never touches the live tables or payments) of humans with realistic mistakes (10–18% strategy errors, human timing spread) plus attacker variants through the real detector scoring with the lab's current config:
`card_counter`, `bet_ramp`, `jitter_timing`, `humanlike` (deliberate mistakes), `fast_cashout`.
Defender hill-climbs/mutates signal weights + sensitivity, keeps a change only if objective = exposureEur + frictionPenalty × humansFlagged improves. Red team: caught variants adapt (more timing jitter, smaller bet ramps, more deliberate mistakes, slower cash-out).
- SSE `lab_round` (tableId null): `{round, seed, caughtPct, falsePosPct, exposureEur, weights:{betCount, accuracy, timing, fastCashout, payoutBank}, sensitivity, attackers:[{type, caught, adapted:string|null}], change:string}` — `change` is one plain-English sentence, e.g. "Attackers added timing jitter → raised timing weight 0.6→0.8" or "No improvement found — kept the current rules".
- `GET /api/lab/state` → `{running, round, seed, autoTune, best:{weights, sensitivity, caughtPct, falsePosPct, exposureEur}, last: <lab_round data>}`
- `GET /api/lab/history?limit=200` → `{rounds:[<lab_round data>]}` (oldest first, ring buffer 500)
- `POST /api/lab/reset` `{seed?}` → `{ok, seed}`; restarts at round 0, emits `lab_round` for round 0.
- `POST /api/lab/autotune` `{on:boolean}` → `{ok, autoTune}`. When on, the live detector config (v2.4 `/api/detector/config`) is set to the lab's best weights + sensitivity after each improving round (emits `detector_config`).
## v2.4 — Live detector configuration and sensitivity sweep

| Route | Request body | Response |
|---|---|---|
| `GET /api/detector/config` | – | DetectorConfig |
| `POST /api/detector/config` | Partial DetectorConfig, including partial nested objects | Updated DetectorConfig, or 400 `bad_request` for invalid fields or values |
| `GET /api/detector/sweep` | – | `{points:[Point], current:Point}` |

DetectorConfig defaults to `{weights:{bet_count:0.55, accuracy:0.62, timing:0.76, fast_cashout:0.2, payout_bank:0.35}, thresholds:{watch:40, review:70, hold:85}, sensitivity:0.5}`.
Weights and sensitivity are finite numbers in [0,1]. Thresholds are finite numbers satisfying
`0 < watch < review < hold <= 100`. The score is rounded from `raw * 4 ** (2 * sensitivity - 1)`
and capped at 100, or 69 before 15 hands. Here `raw` is the calibrated combined score before rounding or capping,
with each signal's contribution given by its strength times its evidence weight times its configured weight.
The highest threshold met determines the level. Config is in memory and survives room resets.

A successful POST re-scores every known player since the room reset from retained evidence, including departed players.
It emits the usual `suspicion` updates when the score or level changes and `alert` on upward level crossings.
It also emits `detector_config` on the casino SSE stream with `tableId:null` and
`data:{config, players:[{playerId, name, score, level}]}`. Re-scoring does not create holds or payments.

The sweep evaluates the current active roster at sensitivities 0.1 through 1.0 in steps of 0.1 and at the configured
sensitivity (`current`), using the configured weights and thresholds. It uses retained evidence without updating reports
or emitting events. A Point is `{sensitivity, botsCaught, humansFlagged, falsePositivePct, exposureEur}`.
Using the same kinds as `/admin/truth`, caught bots are API players at hold, flagged humans are sim players at
review or hold, and falsePositivePct is the percentage of sim players flagged (0 with no sim players).
Exposure is the sum in euros of active API player balances whose projected level is below hold.
