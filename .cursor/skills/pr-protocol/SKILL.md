---
name: pr-protocol
description: Open or update a GitHub pull request for a Cursor cloud agent ticket. Use when creating a branch, committing, or opening a PR. Do not use for local dispatcher work that must not push.
---

# PR protocol (Cursor cloud agents)

You work on GitHub and open a PR. Keep it small and reviewable.

## Branch
- Name: `cursor/<ticket>-<short-slug>` (example: `cursor/T4-slot-ui`).
- Branch off the default branch (`main` unless the ticket says otherwise).
- Do not push to `main`, `integration`, or `agent/*`.

## Commits
- Small, focused commits. Message: `[TICKET] what changed`.
- Touch only files your ticket owns, plus `SUMMARY-<ticket>.md`.
- Never commit secrets, `.env`, auth files, or `node_modules`.

## PR
- Title: `[TICKET] short description`.
- Body:

```
## Ticket
<id> — files owned: …

## What changed
-

## How to run
- `npm test`
- `npm start` (and what to click)

## Risks / open questions
-
```

- One ticket per PR. If you outgrow the owned files, stop and say so rather than expanding scope.
- Link the ticket id in the first line of the body. Request review from the orchestrator. Do not self-merge unless told to.
