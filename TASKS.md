# TASKS board — House Edge MVP (round r1). Orchestrator owns this file.

Base for all r1 tickets: branch `house-edge`, commit listed in each ticket prompt (`BASE_SHA`). Contract: `interfaces/CONTRACT.md`.

| id | title | owner | status | branch | files owned | test command | acceptance |
|----|-------|-------|--------|--------|-------------|--------------|------------|
| ORCH | contract, payment adapters, glue, verify | orchestrator | done | house-edge | interfaces/**, src/payments/**, src/env.js, package.json, scripts/**, test/payments.test.js, TASKS.md, README.md, .env.example | npm test | adapters never throw; stripe off → skipped; live key refused |
| T1 | engine + rules + detector + attackers + server | codex | in-progress | agent/codex-T1 | src/engine/**, src/server.js, test/engine.test.js, test/server.test.js, docs/agent-summaries/T1.md | npm test (engine); server tests run by orchestrator | see T1 prompt §Acceptance (demo story r1/r2/r3, boundary table) |
| T2 | rough UI | claude | in-progress | agent/claude-T2 | public/index.html, public/app.js, public/style.css, docs/agent-summaries/T2.md | open index.html against fixtures (`?fixture=1`) | all data-qa hooks present; renders round.json; buttons call contract routes |
| R1 | review money path (stripe.js, obp.js, cashout/affordability rules) | codex | todo | – | read-only | npm test | first line APPROVE/CHANGES-REQUESTED; severity tags |
