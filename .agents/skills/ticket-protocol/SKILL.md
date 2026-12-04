---
name: ticket-protocol
description: How to start and finish any ticket in this repo. Use at the beginning of a ticket, before editing files, and again before finishing. Also use when writing SUMMARY-<ticket>.md or when tempted to edit a file you do not own.
---

# Ticket protocol

## Start
1. Read `AGENTS.md`, then `interfaces/CONTRACT.md` (and any schema it points to).
2. Find your row in `TASKS.md` by ticket id. Note owner, branch, **files owned**, and acceptance criteria.
3. If the ticket, the contract, and the prompt disagree, **stop**. Write the conflict in `SUMMARY-<ticket>.md` and do not guess.

## Work
- Touch **only** files listed as owned for your ticket (plus `SUMMARY-<ticket>.md`).
- Do not edit `interfaces/CONTRACT.md` or another ticket's files. If the contract must change, describe the proposed edit in your SUMMARY and leave the file alone.
- Do not switch branches, rewrite history, or push.
- Do not `git commit` if you are Codex (the dispatcher commits). Claude or Cursor: small commits, message `[TICKET] what changed`.
- Prefer existing patterns. No new dependency unless the SUMMARY explains why.

## Finish
1. Run the test command from the ticket or `npm test`. Do not finish on red unless the SUMMARY says what failed and why you stopped.
2. Write `SUMMARY-<ticket>.md` (max ~20 lines) with:
   - What changed (files)
   - How to run and verify
   - Risks
   - Open questions, including any contract change the orchestrator must make
3. If you are stuck or would have to invent behavior not in the contract, **stop and report** in the SUMMARY instead of guessing.
