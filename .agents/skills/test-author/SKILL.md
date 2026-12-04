---
name: test-author
description: Write tests from interfaces/CONTRACT.md, including before implementation exists. Use when the ticket is to add tests, coverage, or characterization tests. Do not use for production implementation or for chaos and adversarial suites (use chaos-tester).
---

# Test author (Codex)

## Contract first
- Tests follow the contract, not the current source. If code is missing or disagrees with `interfaces/CONTRACT.md`, the **contract wins**: write the assertion so the test fails until the implementation matches.
- Do not weaken a test to match a buggy implementation. Note the conflict in the SUMMARY.

## What to cover
- Every exported function and HTTP endpoint in the owned scope.
- Every documented error code and status.
- Invariants: `balance >= 0`, idempotent retries, atomic apply, mandate expiry and scope.
- Edges: 0, 1, max, empty string, unknown id, invalid types, missing fields.
- Deterministic: seed PRNGs; no real network; no live Stripe or OBP; fake clocks for expiry.

## Style
- Use the repo's runner (`npm test` / `node:test` unless the ticket says otherwise).
- Name tests after the behavior (`applySpin rejects non-integer bet`), not only after the function.
- Touch only owned test files. Do not "fix" production code unless the ticket also owns it; report instead.
