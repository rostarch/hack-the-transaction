# Views rationale (C4B)
**Table = a drawing, not a UI.** The table is a plan: hairline double edge, a dimension line carrying min/max, a shoe drawn as a gauge, other players reduced to ringed dots. Only the focused player's and dealer's cards are bright (flat off-white, mono rank, outlined ♡♢ vs ♠♣ so suits need no colour). Colour is reserved for suspicion: the score, his ring and the bars that matter turn amber, then red at hold.
**One idea per screen.** Table: bars of his bet sit inside amber bands where the deck is hot; the 3.0× ratio puts the answer in a number. Journey: one line, three threshold lines, the line itself changes colour exactly at 40/70/85 (hard gradient stops in user space), signals light up as a playhead passes their hand, and the line ends in a cash-out that is physically cut off — dashed houseedge01 ✕ lumenneo01.
**Typography.** Geist 200 for figures (score, €, ratio), mono caps for labels, sans only for sentences a juror reads.
**Pushback.** The ticket's "bet history vs heat" could be a scatter; bars on shaded columns read faster than axes. The risk curve is monotone-interpolated between real crossings rather than faked per hand.
## 3 ideas with more time
1. Scrub the journey: drag the playhead and the table view (cards, count) rewinds to that hand — link both screens.
2. "Counterfactual" ghost: dashed line of what a normal player's risk would be over the same hands.
3. Per-hand risk series from the detector (`series` already supported) with tiny ticks for each hot-deck big bet, so the curve itself is evidence.
