# C3U — live casino floor UI
**Changed:** rewrote `public/index.html`, `public/style.css`, `public/app.js` (vanilla JS, no deps; Google Fonts link only). `public/table.html` untouched.
**Run:** `SPEED=50 node src/server.js`, open http://localhost:3000/. Hotkeys: F floor, T most suspicious, 1/2/3 speed, R reset(seed 7), ? legend, Esc close.
**What it does:** 6 half-moon tables (DOM+CSS, scaled to fit), 7 seats, chips, cards animated from the shoe (animation time shrinks at 10×/50×), floating +€/−€, suspicion halos (watch/review amber, hold red pulse), watchlist with sparklines, alerts, held cash-outs (Stripe link), KPIs, speed control, focus drawer (big table, deck-heat meter from client-side Hi-Lo, bet history coloured by heat, reasons, score dial). Works with no suspicion events (no glows, calm placeholders).
**Tests:** `npm test` 24/24 pass.
**Risks / notes:**
- Deck heat is computed from events seen since page load; after a mid-shoe load it is off until the next `shuffle`.
- Bet history only covers bets seen since load.
- GGR comes from polling `/api/state` every 2.5s (totals are not in events).
- Table/Journey/Scale rail views show "Coming in the next act".
- Verified only by headless-Chrome screenshot of the floor; the suspicion, focus drawer, alert and hold paths were not exercised live (no detector events yet).
**Files:** public/index.html, public/app.js, public/style.css, docs/agent-summaries/C3U.md
