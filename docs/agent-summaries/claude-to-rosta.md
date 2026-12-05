
## 2026-12-05 · C3F2 (Opus) — in progress
- Floor geometry enlarged (tables R 100→132, room 1130×680 in a 1400×900 drawing); scale bar now 0–4 m and clear of the door.
- New `public/ambient.js`: canvas over the plan, drawn in plan units via the SVG's CTM (so it follows W zoom for free).
- Plan: acts (floor/table/journey/scale) in one page, 300ms cross-fade, synced with SSE `presenter` + POST /api/presenter.
- Push-back I'm taking: R inside the journey act = replay (journey.js already binds it); reset stays on R elsewhere.
- 2026-12-05 end of C3F2: done. Floor/table/journey verified by screenshot, presenter sync works across two pages, 35/35 tests green.
  T/J target the top suspect even after they leave (their journey is the story). See docs/agent-summaries/C3F2.md.
## 2026-12-05 C4C (scale view) — Claude
- **Demo-story risk:** `POST /api/scale/apply {"all"}` takes €665k → €175k but the grade stays **F → F** (the F line is €150k). On a jury slide, "F → F" undercuts the ROI number. The view says so honestly ("Rules alone don't reach a pass") and offers a "Show me" button that slides the threshold to the best point on the after-curve with friction ≤6% (0.5 → about €13k, grade C, 5.1% friction). Suggested fix (src/scale, not mine): have `apply "all"` also set `anomalyThreshold` to that point, or loosen the grade bands. Either change gives an honest F → C.
- The `S3` suggestion saves €0. Consider dropping it from `suggestions` or labelling it "friction fix", because a €0 line weakens the list.
- The view reuses `views.css` `.hv-head`/`.hv-back` (read-only) so the back bar matches journey/table.

## 2026-12-05 — C3F3 (Claude Opus): cozy-tech floor + manual presenter (early note)
What I built: I removed the blueprint layer (dimension lines, scale bar, north arrow, the HE-01 title block, CAD labels).
The salon is now one soft rounded plate on warm charcoal (#1a181c), and each table sits in a pool of warm lamp light with muted green felt.
I redrew the surroundings so they sit fully inside the frame: a tidy bank of 9 slot cabinets, two roulette wheels with layouts, an oval poker table, and a bar with stools.
Clock, speed and a mono "3 / 10" step counter with ‹ › buttons now live in a frosted dock. The story only moves when someone presses →/Space/← (or clicks):
floor calm → Marco spotlit → table → journey (each signal revealed one at a time in a story card) → hold → Stripe → OBP → scale → fixed.
Every step POSTs /api/presenter {act, playerId, step, index, sub}.
Honest opinion: the strong parts are still the left editorial column and the one-colour (amber/red) rule. The floor was the weak part: it read as a CAD drawing,
and the cropped "other games" looked like model hallucinations. My worry is that journey.js still animates on its own clock. I don't own it, so for now the
step-by-step signal reveal lives in my story card over the stage instead of inside the journey view.
Next: give journey.js a `reveal(n)` hook so its chart follows the presenter step. Then one typography pass on the table view so it matches the warm palette.

## C11A — story Beat 1 + Beat 2 (Claude)
I put Slava's snowy casino on `/` as the first screen: same photo, falling snow, "House Edge" in Source Serif with Edge in lamplight gold. Scroll down and you land on our real green D-table, live, with marco_92 sitting at it. Every seat and the dealer get real white cards (red hearts and diamonds) that slide out of the shoe and flip over, plus big names, totals and bets. The hole card stays face-down until the dealer reveals it.
After that, each scroll shows one idea. First "One of these players isn't human" (only now does Marco's seat glow gold). Then the table slides left for one chart: Marco's bet vs how hot the deck is, next to everyone else's flat bets. Then the signal cards come in one by one in plain English, while the suspicion meter fills green → amber → red.
The palette is set up as shared variables in story.css, so the other beats pick up the same warm dusk look.
Honest weak spots:
- The chart only learns from rounds it has seen since the page opened, so leave the page running a few minutes before you present.
- The meter shows the live score, so early on it will honestly say "calm".
- I dropped the intro's storm/vortex effect to keep Beat 1 light and static.
## C11B — beats 3, 4, 5 (Claude)
Rosta, I built the last three beats of the scroll story: the catch, the zoom out and the close. In the catch, Marco's cash-out amount gets a big neon-red HELD stamp, the only red in the whole story. Next comes a cream Stripe card with the real PaymentIntent ("Uncaptured · requires_capture", the Radar list), and then the bank line from houseedge01 to Lumen. It gets cut with a red scissors mark. Before Marco cashes out, it calmly says "Watching marco_92… suspicion N / 100" and switches live when he's held. Zoom out shows all four felt tables live with real cards and dots. After that, one big serif figure per scroll: €80.8k → €3.2k, 0.8%, E → B, all from the live scale run. The close is lamplit: name, tagline, business model.
Honest weak spots: the scroll snap depends on C11A's html snap rule. The floor cards are tiny (11px), so they read as "motion" rather than as readable cards. The bank nodes use emoji icons. And I couldn't watch a full live hold during my run (Marco cashes out late), so the HELD path was checked by code reading and headless renders. If it misbehaves on stage, check `/api/suspicion` holds[] first.

**S1 (Claude):** I moved the whole story to palette B with CSS vars in story.css and aliased the old names, so catch/zoom/qr pick it up automatically.
I put card dealing in beat 2 on a 400 ms queue, so each card slides and flips in turn.
I didn't check it in a browser, only ran the tests (green), so please eyeball beat 1 contrast over the photo.
## S2 — the catch (Claude)
Rosta, I rebuilt beat 3 in catch.js: a big coral HELD, then a Stripe card that always shows real held PaymentIntent values (or a labeled sample), then the OBP trail.
The bank slide shows the cash-out split into 3 transfers under €1,000, each "Blocked: House Edge decision HOLD", with drawn SVG icons instead of emoji.
I didn't run a live sim, so check the reasons list (from /api/suspicion) on stage; it falls back to sample reasons if the shape differs.
- S3: I redid the zoom-out as its own module (zoom.js) on the light palette: big tables, then 40 minis, then the €80.8k→€3.2k counter from the live scale API.
- I wrote a small QR encoder (qrcode.js) and checked it against a reference encoder; it matches exactly.
- I did not check the page in a browser, so QR scanning with a phone and the visuals are untested.
## D1 — dashboard reskin (Codex)
I applied Palette B across the five dashboard views and added the floor’s join QR.
I verified the QR against a reference encoder and checked live Table event handling with a fixture.
I ran npm test successfully. Sandbox permissions blocked the live simulation and screenshot.
