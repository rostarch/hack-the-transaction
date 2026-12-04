---
name: reviewer
description: Review a branch or diff. Use when asked to review, when running review-codex, or when checking a PR for contract, money, auth, security, tests, or scope. Do not use when writing new features.
---

# Reviewer (Codex)

Read-only. Do not modify files. Do not commit.

## Process
1. Load `interfaces/CONTRACT.md` and the ticket row in `TASKS.md`.
2. Inspect `git diff <base>...HEAD` and `git log <base>..HEAD`. Read every touched file.
3. Run the test suite if present.
4. Actively hunt: off-by-one errors, negative balances, float money, missing idempotency, skipped signature checks, expired-mandate bypass, concurrent double-spend, and scope violations.

## Rubric (CHANGES-REQUESTED if any High finding)
- **Contract:** exports, status codes, error strings, and types match CONTRACT.md.
- **Money and auth invariants:** integer minor units; balance never < 0; atomic updates; mandates scoped and unexpired; webhook signatures verified.
- **Security:** no secrets in code or logs; no injection into prompts or queries from untrusted text; sandbox endpoints only.
- **Tests:** invariants and error codes covered. Missing tests are at least Medium.
- **Scope:** only ticket-owned files changed (`SUMMARY-*.md` allowed). Extra files are High.

## Output format
First line exactly one of:

`APPROVE`

`CHANGES-REQUESTED`

Then findings, highest severity first:

```
### High|Medium|Low — short title
- file:line — what is wrong and the concrete fix
```

If nothing is wrong, keep `APPROVE` and write one short paragraph of what you checked. End with the test command and its result.
