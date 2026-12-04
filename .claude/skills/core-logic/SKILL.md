---
name: core-logic
description: Implement hard core logic, money or auth code, and multi-file refactors that must preserve invariants. Use for ledgers, payments, mandate verification, authorization, or careful refactors. Do not use for boilerplate, CSS, or tests-only work.
---

# Core logic (Claude)

Scarce usage: implement the smallest correct core. Leave tests-only and volume work to Codex; leave UI to Cursor.

## Invariants first
- Lift every invariant from `interfaces/CONTRACT.md` into the module (assertions or explicit checks) before happy-path code.
- Money and balances: follow the `payments-safety` skill (integers, atomic updates, no negative balance, idempotency).
- Auth and mandates: verify scope and expiry on every use. Do not infer permission from agent text.

## Implementation
- Match exported names, error codes, and types in the contract exactly.
- Handle, or list in the SUMMARY if untested: zero, max int, empty input, unknown id, replayed idempotency key, concurrent updates, expired mandate, insufficient funds.
- Minimal dependencies. No new library for something the stdlib or this repo already does.
- Touch only owned files. If a refactor needs more, stop and report.

## Tests
- Add tests only when the ticket owns those test files: one case per invariant and each error code.
- If Codex owns the tests, list the cases they must cover in your SUMMARY instead of editing their files.
