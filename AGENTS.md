# AGENTS.md — shared rules for every agent (Cursor, Claude Code, Codex)

You are one of several agents working in parallel on this repo, each on its own branch.

1. **Interface first.** Before implementing, read/define the contracts in `interfaces/` (types, JSON schemas, API specs). Never change an interface unless your ticket says so; if you must, stop and say so in your summary.
2. **Only touch files listed in your ticket** (`Files owned` in TASKS.md / your prompt). Need something else? Don't edit it — note it in your summary.
3. **Small commits** with the message `[TICKET] what changed`. Never rewrite history, never push, never switch branches.
4. **Run the tests before finishing** (`npm test` or the command in the ticket). Don't finish on red unless you explain why.
5. **No secrets in code or logs.** Config via env vars; use `.env.example` for names only.
6. **Write a short summary** to `SUMMARY-<TICKET>.md`: what you did, what's untested, open questions, files touched (max ~15 lines).
7. Prefer boring, readable code. No new dependencies without saying why in the summary.

Roles: Claude Code = core logic/architecture. Codex = tests, review, fixes. Cursor agents = UI, endpoints, integrations.
