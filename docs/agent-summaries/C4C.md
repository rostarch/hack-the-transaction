# C4C — Scale view (Claude)
**What:** `public/views/scale.js` exports `mountScale(el,{onClose}) → {update(data?), destroy()}` (vanilla ES module). Flow:
- **Fast-forward:** 300 attempts stream in by type over 3 s (60 ticks per attacker row; white = caught, red = leaked).
- **Headline:** Source Serif, "€665k a month *walks out the door*.", with a large grade letter (red for E/F, amber for C/D).
- **Attacker rows:** hairline rows with thin leaked-€ bars.
- **Fraud-vs-friction slider:** sits over `curve`, interpolated linearly. Shows fraud blocked %, honest players blocked % and € still leaking, with its grade.
- **Fixes:** the suggestions list, then "Apply fixes" (`suggestionId:"all"`) → big serif before/after grades and ROI. After apply, the slider switches to the after-curve.
- **Report link:** "Export red-team report ↗" opens `/api/scale/report` in a new tab.
- **Keys:** ESC closes, R replays, A applies.

`scale.css` holds the styles (tokens.css + views.css `.hv-head`, both read-only). `scale-preview.html` is a standalone harness.
**Run:** `PORT=3901 node src/server.js` → http://localhost:3901/views/scale-preview.html (screenshots checked before and after apply).
**Risks / open:**
- `apply "all"` gives F → F (€175k > €150k F line). The view handles this honestly: a "Rules alone don't reach a pass" line plus a "Show me" button that animates the threshold to the best point with friction ≤6% (≈€13k, grade C). Server-side options are in claude-to-rosta.md.
- The grade the slider shows is computed client-side from the contract's grade bands (`assumptions.grade`). If those bands change, update `GRADES` in scale.js.
- If fetch fails, the view shows the error in the subtitle. There is no offline fixture.
- The view uses a Google Fonts import via tokens.css.
**Files:** public/views/scale.js, public/views/scale.css, public/views/scale-preview.html, docs/agent-summaries/C4C.md, docs/agent-summaries/claude-to-rosta.md (appended). No new deps.
