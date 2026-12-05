
## 2026-12-05 C4C (scale view) — Claude
- **Demo-story risk:** `POST /api/scale/apply {"all"}` takes €665k → €175k but the grade stays **F → F** (the F line is €150k). On a jury slide, "F → F" undercuts the ROI number. The view says so honestly ("Rules alone don't reach a pass") and offers a "Show me" button that slides the threshold to the best point on the after-curve with friction ≤6% (0.5 → about €13k, grade C, 5.1% friction). Suggested fix (src/scale, not mine): have `apply "all"` also set `anomalyThreshold` to that point, or loosen the grade bands. Either change gives an honest F → C.
- The `S3` suggestion saves €0. Consider dropping it from `suggestions` or labelling it "friction fix", because a €0 line weakens the list.
- The view reuses `views.css` `.hv-head`/`.hv-back` (read-only) so the back bar matches journey/table.
