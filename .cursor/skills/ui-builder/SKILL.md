---
name: ui-builder
description: Build or polish frontend UI, dashboards, and demo screens. Use when working in HTML, CSS, or frontend JS, when preparing a live demo, or when layout looks wrong. Do not use for backend money logic or API contracts.
---

# UI builder (Cursor)

## Demo first
- The happy-path demo must be obvious in one glance: primary action, current state (balance, mandate, last event), and errors.
- Use a short, consistent design system: 4–6 colors, two fonts max, 8px spacing scale, one button style, one card style. Reuse it on every screen.
- Motion only when it explains state (a spin, payment pending or blocked). No decorative lag.

## Build
- Match API shapes in `interfaces/CONTRACT.md`. Do not invent fields or silent defaults that hide errors.
- Empty, loading, and error states are required. Errors are readable; never raw stacks or secrets.
- Accessible basics: labels, contrast, keyboard on the main action, no color-only status.

## Verify
- Run the app and click the demo path yourself. Check the desktop width used for the jury demo and a narrow viewport.
- No layout jank: no content jump, overflow, or overlapping controls. Fix CSS before opening the PR.
- If the backend is missing, work against contract-shaped stubs and say so in the SUMMARY and PR.
