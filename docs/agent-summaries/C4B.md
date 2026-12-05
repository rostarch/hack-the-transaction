# C4B — Table zoom + Journey views
**Changed (all new, under public/views/):** `table.js` (`mountTable`), `journey.js` (`mountJourney`), `views.css`, `preview.html`.
**Run:** start server (`PORT=3601 SPEED=50 node src/server.js`) + `node bots/marco.js --url http://localhost:3601 --hands 80 --brain-port 3602`, open `/views/preview.html#table` or `#journey` (keys 1/2, `?player=` override).
**Integration:** `mountTable(el,{playerId,getState,onClose})`; getState → `{tbl,susp,cnt}`; optional `bets:{[pid]:[{amt,tc}]}` (same shape as app.js `S.bets`) gives full bet-vs-heat history, otherwise the module samples bets itself while mounted. `mountJourney(el,{playerId,onClose})` fetches `/api/journey/:id`, falls back to an embedded copy of the fixture on any failure; `update()` refetches, `update(data)` renders given data. Both auto-link tokens.css/views.css; ESC calls onClose; R replays the journey.
**Verified:** screenshots with live server + marco bot (table with bet-vs-heat bars and 3.0× ratio; journey final and mid-animation). `npm test`: 30/30 pass.
**Risks:** risk curve is drawn through known points (level crossings/hold), monotone-interpolated — it is not per-hand data (optional `data.series:[{hand,score}]` is used if the endpoint ever provides it). Journey fallback to fixture means a 404 shows marco's data for any player. Table view re-renders SVG on each update(); fine at ~4 Hz.
**Open:** live `/api/journey` was available in the preview run (marco data rendered); the 404→fixture path is only code-reviewed.
**No new deps.**
