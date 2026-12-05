const $ = (q) => document.querySelector(q);
const qa = (n) => $(`[data-qa="${n}"]`);
const fixture = location.search.includes('fixture');
const eur = (n) => '€' + Number(n || 0).toLocaleString('en-IE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let state = null, prev = null;

async function api(method, path, body) {
  if (fixture) {
    if (path === '/api/state') return (await fetch('../interfaces/examples/state.json')).json();
    if (path === '/api/round') return (await fetch('../interfaces/examples/round.json')).json();
    if (path === '/api/reset') return (await fetch('../interfaces/examples/state.json')).json();
    if (path === '/api/rules') return { rules: state.rules };
  }
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const setErr = (m) => { qa('error').textContent = m || ''; };
const list = (id, items, fn, qaName, empty) => {
  $(id).innerHTML = items.length ? items.map((x) => `<div class="he-row" data-qa="${qaName}">${fn(x)}</div>`).join('') : `<div class="he-dim">${empty}</div>`;
};

function renderHeader() {
  qa('obp-badge').textContent = state.obp.label;
  qa('stripe-badge').textContent = state.stripe.mode === 'test' ? 'Stripe: test mode' : 'Payments: simulated (no Stripe key)';
  qa('round-no').textContent = state.round;
  qa('generation').textContent = 'gen ' + state.generation;
}
function renderRules() {
  const d = state.defaultRules || {};
  qa('rules-table').innerHTML = Object.entries(state.rules).map(([k, v]) =>
    `<tr class="${d[k] !== v ? 'he-changed' : ''}"><td>${esc(k)}</td><td>${esc(v)}${d[k] !== v ? ` <span class="he-dim">(default ${esc(d[k])})</span>` : ''}</td></tr>`).join('');
}
function delta(cur, old, label, lowerBetter) {
  if (old == null) return '';
  const d = Math.round((cur - old) * 100) / 100;
  if (!d) return `<small class="he-dim">= ${label}</small>`;
  const good = lowerBetter ? d < 0 : d > 0;
  return `<small class="${good ? 'he-up' : 'he-down'}">${d > 0 ? '▲ +' : '▼ '}${d} ${label}</small>`;
}
function renderRound(r) {
  const t = r.totals, p = prev ? prev.totals : null;
  const stat = (q, v, l, dl) => `<div class="he-stat"><b data-qa="${q}">${v}</b><span>${l}</span> ${dl}</div>`;
  $('#score').innerHTML =
    stat('fraud-caught', `${t.fraudCaught} / ${t.fraudActors}`, 'fraud caught', delta(t.fraudCaught, p?.fraudCaught, 'caught', false)) +
    stat('eur-lost', eur(t.eurLost), 'lost', delta(t.eurLost, p?.eurLost, '€', true)) +
    stat('honest-blocked', `${t.honestBlocked} / ${t.honestActors}`, 'honest blocked', delta(t.honestBlocked, p?.honestBlocked, 'blocked', true)) +
    stat('friction-pct', t.frictionPct + '%', 'friction', delta(t.frictionPct, p?.frictionPct, 'pts', true));
  list('#breaches', r.breaches, (b) => `<span class="he-tag">${esc(b.kind)}</span><span class="he-eur">${eur(b.lossEur)}</span> ${esc(b.explanation)}`, 'breach-row', 'No breaches');
  list('#fps', r.falsePositives, (f) => `<span class="he-tag">${esc(f.kind)}</span> ${esc(f.explanation)}`, 'fp-row', 'No false positives');
  list('#sugg', r.suggestions, (s) => `<b>${esc(s.ruleKey)}</b>: ${esc(s.from)} → ${esc(s.to)}<br><span class="he-dim">${esc(s.reason)} — ${esc(s.expectedImpact)}</span><br>
    <button class="he-btn he-ghost" data-qa="apply-suggestion" data-id="${esc(s.id)}">Apply</button>`, 'suggestion-row', 'No suggestions');
  list('#adapt', r.adaptations, (a) => `${esc(a.kind)}: ${esc(a.param)} ${esc(a.from)} → ${esc(a.to)} — ${esc(a.reason)}`, 'adaptation-row', 'No adaptations yet');
  list('#pays', r.payments, (p) => `${esc(p.label)} <span class="he-dim">${esc(p.pm)}</span> <span class="he-eur">${eur(p.amountEur)}</span><br><span class="he-tag">${esc(p.status)}</span><span class="he-dim">${esc(p.id ?? '–')} ${esc(p.detail)}</span>`, 'payments-row', 'No payments');
  list('#afford', r.affordability, (a) => `${esc(a.accountId)} deposit ${eur(a.depositEur)} → <b>${esc(a.result)}</b> <span class="he-dim">balance ${eur(a.balanceEur)}, income ${eur(a.monthlyIncomeEur)}, ${esc(a.backend)}</span>`, 'afford-row', 'No checks');
  renderGraph(r.graph);
}
function renderGraph(g) {
  const svg = qa('graph'); const cols = { card: 100, account: 450, bank: 800 };
  const byKind = { card: [], account: [], bank: [] };
  (g?.nodes || []).forEach((n) => (byKind[n.kind] || byKind.account).push(n));
  const pos = {};
  for (const [k, ns] of Object.entries(byKind)) ns.forEach((n, i) => { pos[n.id] = [cols[k], 30 + (i + 0.5) * (320 / Math.max(ns.length, 1))]; });
  const fraudKinds = new Set(['bonus_abuser', 'card_tester', 'bot', 'chip_dumper', 'launderer']);
  const nodeFraud = Object.fromEntries((g?.nodes || []).map((n) => [n.id, fraudKinds.has(n.actorKind)]));
  const edges = (g?.edges || []).filter((e) => pos[e.from] && pos[e.to]).map((e) => {
    const [x1, y1] = pos[e.from], [x2, y2] = pos[e.to];
    const color = e.type === 'deposit' ? '#c9a45c' : e.type === 'cashout' && (nodeFraud[e.from] || nodeFraud[e.to]) ? '#d9604c' : '#7d877f';
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="1"><title>${esc(e.type)} ${eur(e.amountEur)}</title></line>`;
  }).join('');
  const nodes = (g?.nodes || []).map((n) => {
    const [x, y] = pos[n.id];
    return `<circle cx="${x}" cy="${y}" r="6" fill="${n.flagged ? '#555' : '#efe9dc'}"><title>${esc(n.actorKind)}</title></circle><text x="${x + 9}" y="${y + 3}">${esc(n.label)}</text>`;
  }).join('');
  svg.innerHTML = edges + nodes;
}
function render() {
  renderHeader(); renderRules();
  if (state.last) renderRound(state.last);
}

async function load() {
  try { state = await api('GET', '/api/state'); if (fixture && !state.last) state.last = await api('POST', '/api/round'); render(); } catch (e) { setErr(e.message); }
}
async function refreshRules() {
  const s = await api('GET', '/api/state');
  state.rules = s.rules; state.defaultRules = s.defaultRules; state.generation = s.generation; renderHeader(); renderRules();
  qa('notice').textContent = 'Rules changed — run next round (attackers will adapt)';
}
async function apply(id) {
  await api('POST', '/api/rules', { suggestionId: id });
}
qa('run-round').onclick = async (ev) => {
  const b = ev.currentTarget; b.disabled = true; b.textContent = 'Running…'; setErr(''); qa('notice').textContent = '';
  try {
    const r = await api('POST', '/api/round', { stripe: true });
    prev = state.last || prev; state = { ...state, round: r.round, generation: r.generation, rules: r.rules, last: r };
    render();
  } catch (e) { setErr(e.message); } finally { b.disabled = false; b.textContent = 'Run round'; }
};
qa('reset').onclick = async () => {
  try { state = await api('POST', '/api/reset'); prev = null; qa('notice').textContent = ''; render();
    if (!state.last) { $('#score').innerHTML = ''; ['#breaches', '#fps', '#sugg', '#adapt', '#pays', '#afford'].forEach((i) => ($(i).innerHTML = '')); qa('graph').innerHTML = ''; }
  } catch (e) { setErr(e.message); }
};
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-qa="apply-suggestion"]');
  if (!b) return;
  try { b.disabled = true; await apply(b.dataset.id); await refreshRules(); } catch (e) { setErr(e.message); b.disabled = false; }
});
qa('apply-all').onclick = async () => {
  try { for (const s of state.last?.suggestions || []) await apply(s.id); await refreshRules(); } catch (e) { setErr(e.message); }
};
load();
