# House Edge · seven-minute demo

## Before the judges arrive

- Use the integrated build with the v2.3 presenter routes and Floor, Table, Journey, and Scale views. Start `npm run demo -- --hands 80` with seed 7. Check that the floor is calm at the opening. Use **3** to accelerate play during the demo and rehearse that Marco reaches a hold before the payment beats. Let the run progress while you cover the earlier screens.
- Sign in to the Stripe test dashboard and open Radar → Lists → **House Edge flagged**. Keep the app, Radar, and `/admin/obp/proof` in neighboring tabs. Check `/admin/payments`, then confirm the bank read-back shows `backend: sandbox` and that the Radar list is available. If offering a phone seat, prepare a QR to the reachable host's `/join`.
- Save a local capture of a rehearsed hold, the Radar entry, the OBP deposit read-back, and the Scale comparison. Keep the clean opening and the evidence captures within reach.

The v2.3 contract defines manual next and previous endpoints. For **→ / ←** cues, install this binding once in the app tab's browser console if the integrated UI has no presenter keys. Close the console before presenting.

```js
addEventListener('keydown', async (event) => {
  const direction = { ArrowRight: 'next', ArrowLeft: 'prev' }[event.key]
  if (!direction || event.repeat || event.defaultPrevented ||
      event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
      event.target.closest?.('input, textarea, select, [contenteditable]')) return
  event.preventDefault()
  const response = await fetch('/api/presenter/' + direction, { method: 'POST' })
  if (!response.ok) console.error('Presenter step failed', response.status)
})
```

Each **→** advances one step. In `journey_signals`, it reveals one signal at a time. Use **←** to back up. Advance when the evidence is on screen.

## Run of show

| Time | Key and step | On screen | Say |
| --- | --- | --- | --- |
| 0:00–0:40 | **F** at `floor_calm`. Press **3** after the hook. | Four tables dealing. Point at Marco in Salon Privé before any alert. | “This is a live casino. One of these players isn't human. There he is, Marco. A player with a seat and a stack of chips.” |
| 0:40–1:10 | **→** to `marco_flagged` when the alert appears. | Marco rises on the watchlist. | “Now the floor has something to go on. The detector has seen his bets and decisions, just like it has for every other player.” |
| 1:10–1:50 | **→** to `table`. | Marco's bets against deck heat. Point at the hotter hands and the larger bets. | “Watch the bars. When the remaining cards favor the player, Marco puts more money on the table. He's a separate process playing through the public API.” |
| 1:50–2:15 | **→** to `journey_deposit`. | First deposit and the start of the risk timeline. | “Start at the deposit. A big first deposit is a clue. We collect evidence as he plays.” |
| 2:15–3:20 | **→** to `journey_signals`, then **→** once for each remaining signal. | Each signal and its hand marker. Follow the order on screen. | For each visible reason, use one line. “Big deposit, brand-new account.” “His responses land at unusually regular intervals.” “He plays the textbook move unusually often.” “His largest bets line up with the hottest deck.” “He registered a different bank for cash-out.” |
| 3:20–3:55 | **→** to `journey_hold` after the final signal. | Hold threshold and Marco's cash-out amount. | “By cash-out, those observations add up. The risk score has crossed the hold threshold, so the casino stops the payout.” |
| 3:55–4:35 | **→** to `stripe_hold`. Open the Stripe link or switch to its dashboard tab, then switch to Radar. | Test PaymentIntent marked uncaptured, the hold description, then Marco's entry in **House Edge flagged**. | “Here is the test authorization in Stripe. It was left uncaptured, and the description says why. That same decision put his email on the Radar list.” |
| 4:35–5:10 | Return to the app and press **→** to `obp_trail`. Switch to the prepared OBP proof tab. | Deposit record at `houseedge01` and the held destination `lumenneo01` with no outgoing transfer ID. | “The deposit is visible in the bank sandbox. Marco asked to cash out to Lumen. His funds never left `houseedge01`.” |
| 5:10–5:55 | Return to the app and press **→** to `scale`. | Baseline E, per-attacker exposure and honest-player friction. | “Now we stress-test the rules against a larger seeded cohort. This run projects about €81,000 a month in exposure under the baseline rules.” |
| 5:55–6:35 | **→** to `scale_fixed`. Use **Apply all** if prompted. | Same cohort at B, about €3,245 monthly exposure, friction at 0.8%, roughly 3,779% modeled ROI. | “Same cohort, stronger rules. Exposure drops to about €3,200 and fewer honest players get held or blocked. That's about 3,779% modeled ROI at €2,000 a month in control costs.” |
| 6:35–7:00 | Stay on `scale_fixed`. Point to the report. | Before and after with suggested rule changes. | “Run House Edge once before shipping a rule change, or subscribe for nightly attack runs. Each run shows what leaked, who got caught in the net, and which rules to export for your team.” |

Use the values on screen when the live run differs. Treat the pricing, nightly runs, and operator rule exports in the close as the proposed SaaS offering.

## If Wi-Fi dies · 30 seconds

- **0–10s** Stay on the localhost floor if it responds. Skip the phone QR. “The game and detector are still running here on the laptop.”
- **10–20s** Open the saved Stripe, Radar, and OBP evidence. “These are captures from our rehearsal. The test authorization stayed uncaptured and the sandbox bank has no outgoing transfer for that hold.”
- **20–30s** Return to local Scale or show the saved comparison. “Here's the same attack cohort with the fixes applied, from E to B.”

## Likely jury questions

1. **Is counting cards fraud?** Card counting alone gives us an observable betting signal. Our test actor automates play, and the demo holds a cash-out based on combined evidence. An operator would set its own review policy.
2. **How do you avoid flagging a skilled player?** Sample-size weighting keeps early evidence weak. The detector looks for several behaviors, and Scale measures how often honest controls are blocked or held as thresholds change.
3. **Did you move real money?** All financial calls use Stripe test mode and the OBP sandbox. The Stripe PaymentIntent models the hold. Approved bank cash-outs are sandbox transfers, and Marco's hold stops the transfer before submission.
4. **Where does the ROI come from?** The seeded model assumes 36 material fraud attempts per month and €2,000 in monthly control costs. Net ROI is projected savings minus that cost, divided by the cost.
5. **How would a casino use this?** Run a seeded cohort against its current rules, apply proposed patches to the same cohort, then review exposure and friction in the printable report. The proposed subscription adds nightly runs and rule exports for the operator's release workflow.
