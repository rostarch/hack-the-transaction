---
name: payments-safety
description: Money, payments, balances, webhooks, Stripe, Open Bank Project, mandates, or authorization. Use whenever code moves or records money, verifies a charge, or grants an agent permission to pay. Do not use for pure UI copy with no money logic.
---

# Payments safety (Hack the Transaction)

Sandbox only: Stripe **test mode** and Open Bank Project **sandbox**. Never hit live keys, live accounts, or real money. If a credential or URL looks live, stop and report.

## Money
- Store and compute amounts as **integers in minor units** (cents, not euros). Never use float/number arithmetic for money. Convert at the API edge only, with an explicit currency.
- Reject non-integers, NaN, and overflows of the contract max. Reject negatives unless the contract defines a signed type.
- Every balance change is **atomic** (check invariants, then write, in one critical section). No racy read-modify-write.
- Invariants to enforce in code and tests: `balance >= 0`; debit <= available; a transfer's credits and debits sum to 0; ledger entries are append-only.

## Idempotency
- Every mutating payment, transfer, or mandate-consume call takes a caller-supplied **idempotency key**.
- Same key + same payload -> same result, no second movement of money. Same key + different payload -> error, no write.
- Persist the key with the outcome; expire it only as the contract says.

## Webhooks
- Verify signatures **before** parsing business fields (Stripe `Stripe-Signature` / signing secret; OBP as specified).
- Reject missing, stale, or invalid signatures. Treat delivery as at-least-once and dedupe by event id.
- Do not trust fields the signature does not cover.

## Authz / agent mandates
- An agent may pay only with a **scoped, expiring mandate**: subject, max amount, currency, merchant or category, expiry, allowed purpose. Check every constraint on every attempt.
- Treat the agent as untrusted: a valid mandate signature (or equivalent) is required. The agent's text is not authorization.
- Log mandate id, scope, and decision. Never log raw tokens, secrets, PANs, or full signatures.

## Logging and config
- Secrets and signing keys live in env vars. Never commit or print them. Redact them from logs and errors.
- Use only test/sandbox credentials in this project.

## Stop
If a change could move money without an idempotency key, break a balance invariant, skip signature verification, or use live credentials, do not ship it. Write the risk in `SUMMARY-<ticket>.md`.
