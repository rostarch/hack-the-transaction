# AGENTS.md — shared rules for every agent (Cursor, Claude Code, Codex)

You are one of several agents working in parallel on this repo, each on its own branch.

1. **Interface first.** Before implementing, read `interfaces/CONTRACT.md` (and `interfaces/` schemas). Never change an interface unless your ticket says so; if you must, stop and describe the change in your SUMMARY for the orchestrator.
2. **Only touch files listed in your ticket** (`Files owned` in TASKS.md / your prompt). Need something else? Don't edit it — note it in your summary.
3. **Small commits** with the message `[TICKET] what changed`. Never rewrite history, never push, never switch branches. Codex does not commit; the dispatcher commits for it.
4. **Run the tests before finishing** (`npm test` or the command in the ticket). Don't finish on red unless you explain why.
5. **No secrets in code or logs.** Config via env vars; use `.env.example` for names only. Stripe test mode and Open Bank Project sandbox only.
6. **Write a short summary** to `SUMMARY-<TICKET>.md`: what changed, how to run it, risks, open questions, files touched (max ~20 lines).
7. Prefer boring, readable code. No new dependencies without saying why in the summary.

Follow the `ticket-protocol` skill on every ticket, and `payments-safety` whenever money, balances, webhooks, or authorization are involved.

## Routing (who does what)

| Agent | Use for | Do not use for |
|---|---|---|
| **Claude Code** | Architecture, hard core logic, anything touching money or auth, multi-file refactors | Boilerplate, CSS, tests-only volume |
| **Codex** | Implementation volume, tests, debugging, reviewing every Claude branch, chaos and adversarial tests | Changing the frozen contract; committing (dispatcher does that) |
| **Cursor cloud** | Isolated, visual, or long-running pieces (frontend, dashboards, separate services); open PRs; run the app to check UI | Money/auth core, contract design |

The orchestrator writes the contract, the TASKS.md board, and tickets, then dispatches via `bin/dispatch-claude`, `bin/dispatch-codex`, and `bin/review-codex`. Cursor cloud agents work from GitHub and open PRs.

## Which skill to use when

| Skill | Who | When |
|---|---|---|
| `ticket-protocol` | all | Starting or finishing any ticket; writing the SUMMARY |
| `payments-safety` | all | Money, balances, webhooks, Stripe, OBP, mandates, authz |
| `architect` | Claude | Designing or extending CONTRACT.md; splitting parallel tickets |
| `core-logic` | Claude | Implementing money/auth core or invariant-preserving refactors |
| `reviewer` | Codex | Reviewing a branch or PR (first line APPROVE / CHANGES-REQUESTED) |
| `test-author` | Codex | Writing tests from the contract, including before code exists |
| `chaos-tester` | Codex | Concurrency, double-spend, replay, malformed input, prompt-injection |
| `ui-builder` | Cursor | Frontend, dashboards, demo polish; check UI by running the app |
| `pr-protocol` | Cursor | Branch naming, small PRs, ticket-linked PR template |

Project skills live in `.claude/skills/`, `.agents/skills/` (mirrored at `.codex/skills/`), and `.cursor/skills/`. Cursor also has `.cursor/rules/orchestra.mdc` (always on).
