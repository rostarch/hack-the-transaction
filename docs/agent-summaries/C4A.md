# C4A

- Added `src/journey/index.js` for reset-aware player timelines, first signal crossings, alert levels, and Stripe/OBP payment evidence.
- Added `src/scale/index.js` and `src/scale/report.js` for seeded projections, a ten-threshold curve, rule comparisons, net ROI, and a printable report.
- Added Journey, Scale, Presenter, and `/join` routes in `src/server.js`. Presenter updates are broadcast over SSE.
- Added `public/join.html` for phone seating, automatic €10 bets, Hit/Stand, card updates, and cash-out.
- `npm test` passed, including `test/journey.test.js` and `test/scale.test.js`. The latter exercised the new HTTP routes and Presenter SSE through the server request listener.
- `PORT=3501 SPEED=1 node --import ./test/hermetic.js src/server.js` failed with `listen EPERM` in the sandbox. Curl could not connect. Physical iOS Safari testing remains open.
- Scale accepts 1–3,000 hands. Grades and the 300-attempt monthly volume are simulation assumptions returned by the API. Apply replays the baseline cohort and deducts €2,000 monthly cost from savings when calculating ROI.
- No new dependencies or contract changes. The dispatcher can commit the owned changes.
