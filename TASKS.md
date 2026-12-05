# TASKS board — House Edge v2 live casino (orchestrator owns). Contract: interfaces/CONTRACT.md

| id | title | owner | status | branch | files owned | test command | acceptance |
|----|-------|-------|--------|--------|-------------|--------------|------------|
| ORCH | contract v2, payments (Stripe customers/PI/holds/Radar list, OBP sandbox tx), glue | orchestrator | chunk 2 done | house-edge | interfaces/**, src/payments/**, package.json, scripts/**, README.md, .env.example, TASKS.md | npm test | adapters never throw; real sandbox default |
| C1 | casino engine + crowd + server + SSE + plain table view | codex | done (merged) | agent/codex-C1 | src/casino/**, src/server.js, public/table.html, test/casino.test.js, test/server.test.js, docs/agent-summaries/C1.md | npm test | rules per contract; deterministic seed; SSE events per schema |
| C2 | marco_92 bot (separate process, HTTP+SSE only) | codex | done (merged) | agent/codex-C2 | bots/**, test/marco.test.js, docs/agent-summaries/C2.md | npm test | Hi-Lo TC, ramp 1-12u, basic+I18, jitter timing, cashout to other bank |
| C3D | detector + hold policy | codex | in-progress | agent/codex-C3D | src/detector/**, test/detector.test.js, minimal src/casino/index.js + src/server.js wiring | npm test | marco reaches hold ~60 hands, crowd <70, held cashout |
| C3U | luxury live floor UI | claude | in-progress | agent/claude-C3U | public/index.html, public/app.js, public/style.css, public/assets/** | load / | chic top-down floor, glows, watchlist, focus drawer |
| C3U2 | floor redesign (Opus) | claude | KILLED (stalled on API connection resets, wrote nothing) | agent/claude-C3U2 | public/index.html, public/app.js, public/style.css, public/assets/** | screenshot | hand-designed look |
| C4A | scale + journey + presenter + join | codex | in-progress | agent/codex-C4A | src/scale/**, src/journey/**, public/join.html, server routes | npm test | per v2.2 |
| C4B | table zoom + journey views (Sonnet) | claude | in-progress | agent/claude-C4B | public/views/** | screenshots | judge-obvious, minimal |
| C3F1 | floor plan + layout (Opus, small run) | claude | in-progress | agent/claude-C3F1 | public/index.html, public/app.js, public/style.css, public/floor-plan.js | screenshot | plan floor |
| C3F2 | floor life + money lines + one-page integration (Opus) | claude | in-progress | agent/claude-C3F2 | public/index.html, app.js, style.css, floor-plan.js, ambient.js | screenshot | |
| C4C | scale view (Opus) | claude | in-progress | agent/claude-C4C | public/views/scale.* | screenshot | |
| C5 | scale numbers/story fix | codex | in-progress | agent/codex-C5 | src/scale/**, test/scale.test.js | npm test | D/E → A/B, idempotent apply |
| C6 | e2e demo check script | codex | in-progress | agent/codex-C6 | scripts/e2e-demo-check.js | run it | all PASS |
| C7 | presenter step API | codex | in-progress | agent/codex-C7 | src/presenter/**, server routes | npm test | v2.3 |
| C8 | README + DEMO-SCRIPT drafts | codex | in-progress | agent/codex-C8 | README.md, docs/DEMO-SCRIPT.md | read | |
| C9 | warm/lighter palette (colour values only) | codex | done | agent/codex-C9 | public/tokens.css, public/style.css | read | |
| C10 | inviting warm redesign: intro act, palette, table cards, simple journey (Opus) | claude | superseded | agent/claude-C10 | public/* | screenshot | |
| C11A | scroll story shell + beats 1-2 (Opus) | claude | in-progress | agent/claude-C11A | public/story/index.html, story.css, beats12.* | screenshot | |
| C11B | scroll story beats 3-5 (Opus) | claude | in-progress | agent/claude-C11B | public/story/beats345.* | screenshot | |
| C12 | legit signals only + 3-seed tests + DEMO-SCRIPT beats (codex) | codex | in-progress | agent/codex-C12 | src/detector/*, test/*, docs/DEMO-SCRIPT.md | test | |
| C13 | adjustable live detector: /api/detector/config + sweep (codex, backend only) | codex | in-progress | agent/codex-C13 | src/detector/*, src/server.js, test/*, interfaces/CONTRACT.md | test | |
| C14 | detector lab: continuous auto-tuning arms race src/lab (codex, backend only) | codex | in-progress | agent/codex-C14 | src/lab/*, test/lab.test.js, src/server.js (lab routes only) | test | |
| C15 | Lab page UI /lab (codex, user-approved 14:40) | codex | in-progress | agent/codex-C15 | public/lab/*, public/index.html nav link, src/server.js route | screenshot | |
| S1 | story palette B + slower dealing (claude sonnet) | claude | in-progress | agent/claude-S1 | public/story/story.css, beats12.*, index.html, experiments/intro.html | screenshot | |
| S2 | story beat3: real Stripe PI card + OBP technical trail (claude sonnet) | claude | in-progress | agent/claude-S2 | public/story/catch.* (+1 line in beats345.js) | screenshot | |
| S3 | story zoom-out redo + QR beats (claude sonnet) | claude | in-progress | agent/claude-S3 | public/story/zoom.*, qr.* (+1 line in beats345.js) | screenshot | |
| D1 | palette B reskin /floor, table, journey, scale, /lab + QR on /floor (codex) | codex | in-progress | agent/codex-D1 | public/ except public/story | screenshot | |
| C3F3 | cozy-tech warm pass + manual presenter (Opus) | claude | done | agent/claude-C3F3 | public/* floor files + tokens | screenshot | |

## C9 brief
Edit ONLY colour values in public/tokens.css and public/style.css (no structure, no selectors added/removed beyond colour props, no JS).
- background warm mid charcoal #2A2724 (body) / #312D29 (stage plate); panels one step lighter #38332E
- text warm off-white #F2EBE1; secondary greys warmed to match, keep readable contrast (>=4.5:1 for body text)
- felt brighter/warmer ~#3F6B55 (rim/edge tones adjusted accordingly)
- stronger warm lamp glow over tables (radial gradient alpha up, warmer hue ~#FFD9A0)
- other-games silhouettes (slots, roulette, poker, bar) more visible: raise stroke/fill opacity ~1.5-2x
- amber stays the one accent; red only at hold.
Acceptance: npm test green; only those two files changed; write docs/agent-summaries/C9.md (5 lines).
