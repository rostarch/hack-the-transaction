# C3D — Detector and cash-out holds

- `src/detector/index.js` tracks Hi-Lo counts and five evidence signals from casino events. It publishes suspicion and escalation alerts and retains score history and holds.
- `src/casino/index.js` exposes registered payout banks and applies holds via the existing payments adapter. `src/server.js` connects the detector and serves `GET /api/suspicion` and snapshot reports.
- `test/detector.test.js` covers strong, sparse, and human-like play, deposits, reset, the HTTP response, and held cash-out wiring. `npm test` passed.
- The combined score uses an exponent that rises from 1 to 1.32 between 20 and 60 hands. This lets sustained play and payment evidence reach hold when few rounds offer a bet ramp.
- Seed 7 at speed 50 with the actual Marco CLI, server handlers, and simulated payments yielded review at hand 23, hold at hand 57, and a held cash-out at hand 80 with score 89. The highest sampled crowd score was 46.
- The sandbox denied TCP binding, so the verification used in-process HTTP and SSE streams. On a host with loopback access, run `PORT=3000 SPEED=50 node --import ./test/hermetic.js src/server.js` and `node bots/marco.js --hands 80 --url http://localhost:3000`.
- Open integration issue. The Stripe adapter already attempts a Radar flag internally on a held payout. The casino also calls the contract's flag hook, so Stripe test mode can attempt flagging twice. The payments adapter is orchestrator-owned.
