
## 2026-12-05 · C3F2 (Opus) — in progress
- Floor geometry enlarged (tables R 100→132, room 1130×680 in a 1400×900 drawing); scale bar now 0–4 m and clear of the door.
- New `public/ambient.js`: canvas over the plan, drawn in plan units via the SVG's CTM (so it follows W zoom for free).
- Plan: acts (floor/table/journey/scale) in one page, 300ms cross-fade, synced with SSE `presenter` + POST /api/presenter.
- Push-back I'm taking: R inside the journey act = replay (journey.js already binds it); reset stays on R elsewhere.
- 2026-12-05 end of C3F2: done. Floor/table/journey verified by screenshot, presenter sync works across two pages, 35/35 tests green.
  T/J target the top suspect even after they leave (their journey is the story). See docs/agent-summaries/C3F2.md.
