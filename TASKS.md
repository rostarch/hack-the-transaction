# TASKS board — House Edge v2 live casino (orchestrator owns). Contract: interfaces/CONTRACT.md

| id | title | owner | status | branch | files owned | test command | acceptance |
|----|-------|-------|--------|--------|-------------|--------------|------------|
| ORCH | contract v2, payments (Stripe customers/PI/holds/Radar list, OBP sandbox tx), glue | orchestrator | in-progress | house-edge | interfaces/**, src/payments/**, package.json, scripts/**, README.md, .env.example, TASKS.md | npm test | adapters never throw; real sandbox default |
| C1 | casino engine + crowd + server + SSE + plain table view | codex | done (merged) | agent/codex-C1 | src/casino/**, src/server.js, public/table.html, test/casino.test.js, test/server.test.js, docs/agent-summaries/C1.md | npm test | rules per contract; deterministic seed; SSE events per schema |
| C2 | marco_92 bot (separate process, HTTP+SSE only) | codex | done, NOT merged (chunk 2) | agent/codex-C2 | bots/**, test/marco.test.js, docs/agent-summaries/C2.md | npm test | Hi-Lo TC, ramp 1-12u, basic+I18, jitter timing, cashout to other bank |
