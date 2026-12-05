const euro = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => entities[char]);

export function renderReport(run, { stripe, obp, recent = [], key = [] }) {
  const payments = [...new Map([...recent, ...key].map((payment) => [payment.id ?? payment, payment])).values()];
  const intents = new Set(payments.map((payment) => payment.stripe?.paymentIntentId).filter(Boolean));
  const transactions = new Set(payments.flatMap((payment) => payment.obp?.backend === 'local' ? []
    : payment.obp?.transactionIds ?? [payment.obp?.transactionId]).filter(Boolean));
  const rows = run.byAttacker.map(({ label, attempts, caught, leakedEur }) =>
    `<tr><th scope="row">${escape(label)}</th><td>${attempts}</td><td>${caught}</td><td>${euro.format(leakedEur)}</td></tr>`).join('');
  const fixes = run.suggestions.slice(0, 3).map(({ title, detail, savesEurMonth }) =>
    `<li><strong>${escape(title)}</strong> · ${euro.format(savesEurMonth)}/month saved<br>${escape(detail)}</li>`).join('');
  const assumptions = Object.values(run.assumptions).map((text) => `<li>${escape(text)}</li>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>House Edge Red-Team Report</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&display=swap');
*{box-sizing:border-box}body{max-width:52rem;margin:3rem auto;padding:0 1.25rem;background:#fff;color:#111;font:15px/1.5 Geist,system-ui,sans-serif}
h1{font-size:2rem;margin:0}h2{font-size:1.15rem;margin:1.8rem 0 .4rem}li+li{margin-top:.35rem}
.summary{display:flex;flex-wrap:wrap;gap:1.5rem;border-block:1px solid #ccc;padding:1rem 0;margin-top:1rem}
.summary p{margin:0}.summary strong{display:block;font-size:1.6rem}.finding{color:#8e4900}.severe{color:#9c1c1c}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:right;border-bottom:1px solid #ccc;padding:.4rem}th:first-child{text-align:left}
@media print{body{max-width:none;margin:0;padding:0}tr,li,.summary{break-inside:avoid}h2{break-after:avoid}}
</style></head>
<body><main><h1>House Edge Red-Team Report</h1>
<div class="summary">
<p><strong class="${'EF'.includes(run.grade) ? 'severe' : 'finding'}">${run.grade}</strong>Risk grade</p>
<p><strong class="finding">${euro.format(run.exposureEurMonth)}</strong>Monthly exposure</p>
<p><strong>${run.fraudBlockedPct}%</strong>Fraud blocked</p>
<p><strong>${run.frictionPct}%</strong>Honest players blocked</p>
</div>
<h2>Attacker results</h2>
<table><thead><tr><th scope="col">Attacker</th><th scope="col">Attempts</th><th scope="col">Caught</th><th scope="col">Simulated loss</th></tr></thead><tbody>${rows}</tbody></table>
<h2>Top fixes</h2>
${fixes ? `<ol>${fixes}</ol>` : '<p>No fixes found for these rules and samples.</p>'}
<h2>Payment evidence</h2>
<ul><li>Stripe mode ${escape(stripe?.mode ?? 'unknown')}. ${intents.size} payment intents in recorded evidence.</li>
<li>Open Bank Project backend ${escape(obp?.backend ?? 'unknown')}. Bank ${escape(obp?.bankId ?? 'unknown')}. ${transactions.size} sandbox transaction references in recorded evidence.</li>
<li>${payments.filter(({ status }) => status === 'held').length} held cash-outs in recorded evidence.</li></ul>
<h2>Simulation assumptions</h2><ul>${assumptions}</ul>
</main></body></html>`;
}
