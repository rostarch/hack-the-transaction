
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
