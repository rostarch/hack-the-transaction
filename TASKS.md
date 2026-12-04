# TASKS board (orchestrator keeps this updated; agents only edit their own row's status)

Status: todo | in-progress | review | changes-requested | done | blocked

| id | title | owner agent | status | branch | files owned | acceptance criteria |
|----|-------|-------------|--------|--------|-------------|---------------------|
| T1 | example: core module | claude | todo | agent/claude-T1 | src/core.js, test/core.test.js | `npm test` passes; exports match interfaces/core.md |
| T2 | example: tests for core | codex | todo | agent/codex-T2 | test/extra.test.js | covers edge cases; `npm test` passes |
| T3 | example: dashboard UI | cursor | todo | agent/cursor-T3 | web/** | renders event stream; no console errors |
