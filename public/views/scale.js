// Scale — "one bot was caught; now 300 attacks". mountScale(el,{onClose}) -> {update(data?), destroy()}
// Data: POST /api/scale/run, POST /api/scale/apply, GET /api/scale/report (CONTRACT v2.2). Vanilla ES module.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Math.round(n || 0).toLocaleString('en-US');
const eurShort = (n) => { n = Math.max(0, n || 0); return n >= 1e6 ? '€' + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? '€' + Math.floor(n / 1e3) + 'k' : '€' + Math.round(n); };
const pct = (n) => (Math.round((n || 0) * 10) / 10).toLocaleString('en-US') + '%';
const GRADES = [[2000, 'A'], [10000, 'B'], [25000, 'C'], [75000, 'D'], [150000, 'E']];
const gradeOf = (x) => (GRADES.find(([lim]) => x < lim) || [0, 'F'])[1];
const RUN_MS = 3000;

function ensureCss() {
  for (const f of ['../tokens.css', './views.css', './scale.css']) {
    const href = new URL(f, import.meta.url).pathname;
    if (![...document.querySelectorAll('link[rel=stylesheet]')].some((l) => l.href.endsWith(href))) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l);
    }
  }
}
async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r.json();
}
// linear interpolation over curve points sorted by threshold
function sampleCurve(curve, th) {
  const c = [...(curve || [])].sort((a, b) => a.threshold - b.threshold);
  if (!c.length) return null;
  if (th <= c[0].threshold) return c[0];
  for (let i = 0; i < c.length - 1; i++) {
    const a = c[i], b = c[i + 1];
    if (th <= b.threshold) {
      const k = (th - a.threshold) / (b.threshold - a.threshold || 1), L = (f) => a[f] + (b[f] - a[f]) * k;
      return { threshold: th, fraudBlockedPct: L('fraudBlockedPct'), frictionPct: L('frictionPct'), exposureEurMonth: L('exposureEurMonth') };
    }
  }
  return c[c.length - 1];
}
// spread `caught` hits evenly over n slots (deterministic) so the stream looks like real arrivals
const caughtMask = (n, caught) => Array.from({ length: n }, (_, i) => caught > 0 && Math.floor((i + 1) * caught / n) > Math.floor(i * caught / n));

export function mountScale(host, { onClose } = {}) {
  ensureCss();
  host.classList.add('hv', 'hs');
  host.innerHTML = `<div class="hv-head"><button class="hv-back" type="button" data-r="back"><span>←</span> Back <span class="kbd">ESC</span></button>
    <div class="hv-title"><span class="cap">Act IV · Scale</span><b>Red-team run</b></div><div class="hv-sp"></div>
    <button class="hs-ghost" type="button" data-r="replay">↻ Replay <span class="kbd">R</span></button>
    <a class="hs-ghost" data-r="report" href="/api/scale/report" target="_blank" rel="noopener">Export red-team report ↗</a></div>
  <div class="hs-body"><div class="hs-wrap">
    <section class="hs-top">
      <div class="hs-hl" data-r="hl"><div class="cap" data-r="kicker">Fast-forward · one month of attacks</div>
        <h1 class="hs-h1" data-r="h1"><span class="num" data-r="count">0</span><span class="hs-of"> / 300 attempts</span></h1>
        <p class="hs-sub" data-r="sub">Every attacker type, the same rules that caught one bot.</p></div>
      <div class="hs-grade" data-r="grade"><span class="cap">Grade</span><b data-r="gl">·</b><span class="hs-gnote cap" data-r="gnote"></span></div>
    </section>
    <section class="hs-sec"><div class="hs-sh"><span class="cap">By attacker</span><span class="cap" data-r="tally"></span></div><div class="hs-rows" data-r="rows"></div></section>
    <section class="hs-sec hs-late" data-r="tradeSec"><div class="hs-sh"><span class="cap">Fraud vs friction</span><span class="cap">drag the threshold — no free lunch</span></div>
      <div class="hs-trade"><div><div class="hs-chart" data-r="chart"></div>
        <input class="hs-range" data-r="range" type="range" min="0.1" max="1" step="0.01" aria-label="Anomaly threshold"></div>
        <div class="hs-read" data-r="read"></div></div></section>
    <section class="hs-sec hs-late" data-r="fixSec"><div class="hs-sh"><span class="cap">Suggested fixes</span><span class="cap" data-r="fixTotal"></span></div>
      <ol class="hs-fixes" data-r="fixes"></ol>
      <div class="hs-apply"><button class="hs-btn" type="button" data-r="apply">Apply fixes <span class="kbd">A</span></button><span class="hs-err" data-r="err"></span></div>
      <div class="hs-ba" data-r="ba"></div></section>
    <footer class="hs-foot hs-late" data-r="assume"></footer>
  </div></div>`;
  const $ = (r) => host.querySelector(`[data-r="${r}"]`);
  const S = { run: null, after: null, apply: null, timers: [], raf: 0, done: false, th: 1 };
  const clear = () => { cancelAnimationFrame(S.raf); S.timers.forEach(clearTimeout); S.timers = []; };

  function renderRows(data) {
    // attacker rows are sample losses over the 300-attempt run; scale them so they sum to the monthly exposure headline
    const sampleSum = data.byAttacker.reduce((t, a) => t + a.leakedEur, 0) || 1;
    const month = (a) => a.leakedEur * (data.exposureEurMonth / sampleSum);
    const max = Math.max(1, ...data.byAttacker.map(month));
    $('rows').innerHTML = data.byAttacker.map((a) => {
      const mask = caughtMask(a.attempts, a.caught);
      return `<div class="hs-row" data-type="${esc(a.type)}"><span class="hs-lab">${esc(a.label)}</span>
        <span class="hs-ticks">${mask.map((c) => `<i class="${c ? 'c' : 'l'}"></i>`).join('')}</span>
        <span class="hs-caught num"><b>${a.caught}</b>/${a.attempts} caught</span>
        <span class="hs-leak"><span class="hs-bar"><i style="--w:${(month(a) / max) * 100}%"></i></span><span class="num">${eurShort(month(a))}</span></span></div>`;
    }).join('');
  }

  function headline(data) {
    $('kicker').textContent = '300 attempts · 5 attacker types · current rules';
    $('h1').innerHTML = `<span class="num">${eurShort(data.exposureEurMonth)}</span> a month <em>walks out the door</em>.`;
    const caught = data.byAttacker.reduce((s, a) => s + a.caught, 0);
    $('sub').textContent = `${caught} of 300 attacks stopped. ${pct(data.fraudBlockedPct)} of fraud blocked while ${pct(data.frictionPct)} of honest players hit friction.`;
    $('gl').textContent = data.grade; $('grade').dataset.g = data.grade;
    $('gnote').textContent = 'A < €2k · F ≥ €150k';
  }

  // fast-forward: 300 attempts arrive interleaved by type over RUN_MS
  function play(data) {
    clear(); S.done = false; host.classList.remove('is-done', 'is-applied'); $('ba').innerHTML = ''; $('err').textContent = '';
    $('kicker').textContent = 'Fast-forward · one month of attacks';
    $('h1').innerHTML = '<span class="num" data-r="count">0</span><span class="hs-of"> / 300 attempts</span>';
    $('sub').textContent = 'Every attacker type, the same rules that caught one bot.';
    $('gl').textContent = '·'; delete $('grade').dataset.g; $('gnote').textContent = '';
    renderRows(data);
    const rows = [...host.querySelectorAll('.hs-row')].map((r) => [...r.querySelectorAll('.hs-ticks i')]);
    const order = []; const maxN = Math.max(...rows.map((r) => r.length));
    for (let i = 0; i < maxN; i++) rows.forEach((r, k) => { if (r[i]) order.push([k, r[i]]); });
    const total = order.length; let shown = 0, caught = 0; const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / RUN_MS), target = Math.round(total * (1 - Math.pow(1 - k, 1.6)));
      while (shown < target) { const el = order[shown++][1]; el.classList.add('on'); if (el.classList.contains('c')) caught++; }
      const c = $('count'); if (c) c.textContent = String(shown).padStart(3, '0');
      $('tally').textContent = `${shown} in · ${caught} caught`;
      if (k < 1) S.raf = requestAnimationFrame(step); else finish(data);
    };
    S.raf = requestAnimationFrame(step);
  }
  function finish(data) {
    S.done = true; host.querySelectorAll('.hs-ticks i').forEach((i) => i.classList.add('on'));
    headline(data);
    $('tally').textContent = `leaked per month`;
    host.classList.add('is-done');
    renderFixes(data); setCurve(S.after?.curve || data.curve, data.rules?.anomalyThreshold ?? 1);
    renderAssume(data);
  }

  function renderFixes(data) {
    const list = (data.suggestions || []);
    const tot = list.reduce((s, x) => s + (x.savesEurMonth || 0), 0);
    $('fixTotal').textContent = list.length ? `${list.length} rules · up to ${eurShort(tot)} / month` : '';
    $('fixes').innerHTML = list.map((s, i) => `<li><span class="hs-n num">${String(i + 1).padStart(2, '0')}</span><div><b>${esc(s.title)}</b><span>${esc(s.detail)}</span>
      <code>${esc(Object.entries(s.rulePatch || {}).map(([k, v]) => `${k} → ${v}`).join(' · '))}</code></div>
      <span class="hs-save num">${s.savesEurMonth > 0 ? '−' + eurShort(s.savesEurMonth) : '—'}</span></li>`).join('');
    $('apply').disabled = !list.length;
  }

  // chart: fraud blocked (solid) vs friction (dashed) across threshold; cursor follows the range
  const W = 640, H = 168, P = 8;
  const xOf = (t) => P + ((t - 0.1) / 0.9) * (W - 2 * P), yOf = (p) => H - P - (p / 100) * (H - 2 * P);
  function setCurve(curve, th) {
    S.curve = [...(curve || [])].sort((a, b) => a.threshold - b.threshold);
    const path = (f) => S.curve.map((c, i) => `${i ? 'L' : 'M'}${xOf(c.threshold).toFixed(1)},${yOf(c[f]).toFixed(1)}`).join('');
    const area = S.curve.length ? `${path('fraudBlockedPct')}L${xOf(S.curve.at(-1).threshold)},${yOf(0)}L${xOf(S.curve[0].threshold)},${yOf(0)}Z` : '';
    const grid = [0, 25, 50, 75, 100].map((p) => `<line class="g" x1="${P}" x2="${W - P}" y1="${yOf(p)}" y2="${yOf(p)}"/>`).join('');
    $('chart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}
      <path class="a" d="${area}"/><path class="f" d="${path('fraudBlockedPct')}"/><path class="h" d="${path('frictionPct')}"/>
      <line class="cur" data-r="cur" y1="${P}" y2="${H - P}"/><circle class="df" data-r="df" r="3.5"/><circle class="dh" data-r="dh" r="3.5"/></svg>
      <div class="hs-axis cap"><span>Strict · 0.10</span><span>Threshold</span><span>1.00 · Lenient</span></div>`;
    $('range').value = th; setTh(+th);
  }
  function setTh(th) {
    S.th = th; const s = sampleCurve(S.curve, th); if (!s) return;
    const x = xOf(th);
    for (const [r, f] of [['df', 'fraudBlockedPct'], ['dh', 'frictionPct']]) { const c = $(r); c.setAttribute('cx', x); c.setAttribute('cy', yOf(s[f])); }
    const cur = $('cur'); cur.setAttribute('x1', x); cur.setAttribute('x2', x);
    const g = gradeOf(s.exposureEurMonth);
    $('read').innerHTML = `<div><span class="cap"><i class="k f"></i>Fraud blocked</span><b class="num">${pct(s.fraudBlockedPct)}</b></div>
      <div><span class="cap"><i class="k h"></i>Honest players blocked</span><b class="num">${pct(s.frictionPct)}</b></div>
      <div><span class="cap">Still leaking</span><b class="num">${eurShort(s.exposureEurMonth)}<small> /mo · ${g}</small></b></div>
      <p class="cap">Threshold <span class="num">${th.toFixed(2)}</span>${S.after ? ' · after fixes' : ' · current rules'}</p>`;
  }

  async function apply() {
    if (!S.run || $('apply').disabled) return;
    $('apply').disabled = true; $('err').textContent = '';
    try {
      const res = await post('/api/scale/apply', { suggestionId: 'all' });
      S.after = res.after; S.apply = res; renderAfter(res);
    } catch (e) { $('err').textContent = 'Could not apply fixes — ' + e.message; $('apply').disabled = false; }
  }
  function renderAfter(res) {
    const b = res.before || S.run, a = res.after;
    // best honest operating point on the new curve: lowest exposure with friction ≤ 6%
    const best = [...(a.curve || [])].filter((c) => c.frictionPct <= 6).sort((x, y) => x.exposureEurMonth - y.exposureEurMonth)[0];
    host.classList.add('is-applied');
    $('ba').innerHTML = `<div class="hs-cmp">
        <div><span class="cap">Before</span><b class="fig hs-gr" data-g="${esc(b.grade)}">${esc(b.grade)}</b><span class="num">${eurShort(b.exposureEurMonth)} / month</span></div>
        <span class="hs-arrow">→</span>
        <div><span class="cap">After fixes</span><b class="fig hs-gr" data-g="${esc(a.grade)}">${esc(a.grade)}</b><span class="num">${eurShort(a.exposureEurMonth)} / month</span></div>
        <div class="hs-roi"><span class="cap">Return on the rules</span><b class="fig num">${Math.round(res.roiPct).toLocaleString('en-US')}<em>%</em></b>
          <span class="num">${eurShort(b.exposureEurMonth - a.exposureEurMonth)} saved for ${eur(res.monthlyCostEur)} / month to run</span></div></div>
      ${best ? `<p class="hs-honest">Rules alone get you to grade ${esc(a.grade)}. Pair them with threshold <b class="num">${best.threshold.toFixed(2)}</b> and exposure falls to
        <b class="num">${eurShort(best.exposureEurMonth)}</b> (grade ${gradeOf(best.exposureEurMonth)}) for ${pct(best.frictionPct)} honest friction.
        <button class="hs-link" type="button" data-th="${best.threshold}">Show me ↑</button></p>` : ''}`;
    setCurve(a.curve, b.rules?.anomalyThreshold ?? 1);
    const btn = $('ba').querySelector('[data-th]');
    if (btn) btn.onclick = () => { animateTh(+btn.dataset.th); $('tradeSec').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  }
  function animateTh(to) {
    const from = S.th, t0 = performance.now();
    const f = (now) => { const k = Math.min(1, (now - t0) / 700), e = 1 - Math.pow(1 - k, 3), v = from + (to - from) * e; $('range').value = v; setTh(v); if (k < 1) S.raf = requestAnimationFrame(f); };
    cancelAnimationFrame(S.raf); S.raf = requestAnimationFrame(f);
  }
  function renderAssume(data) {
    const a = data.assumptions || {};
    $('assume').innerHTML = Object.entries(a).map(([k, v]) => `<p><span class="cap">${esc(k)}</span>${esc(v)}</p>`).join('');
  }

  async function load() {
    $('err').textContent = '';
    try { S.run = await post('/api/scale/run', {}); S.after = null; S.apply = null; play(S.run); }
    catch (e) { $('sub').textContent = 'Scale run unavailable — ' + e.message; }
  }

  const onKey = (e) => {
    if (e.target.closest?.('input,textarea')) { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.key === 'Escape') onClose?.();
    else if (e.key === 'r' || e.key === 'R') S.run ? (S.after = null, play(S.run)) : load();
    else if ((e.key === 'a' || e.key === 'A') && S.done) apply();
  };
  $('back').onclick = () => onClose?.();
  $('replay').onclick = () => (S.run ? (S.after = null, play(S.run)) : load());
  $('apply').onclick = apply;
  $('range').oninput = (e) => setTh(+e.target.value);
  document.addEventListener('keydown', onKey);
  load();

  return {
    // presenter step scale_fixed: apply all fixes and bring the before→after comparison into view
    async applyFixes() {
      for (let n = 0; n < 40 && (!S.run || $('apply').disabled) && !S.after; n++) await new Promise((r) => setTimeout(r, 150));
      if (!S.after) await apply();
      $('ba').scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    update(data) { if (data && data.byAttacker) { S.run = data; S.after = null; play(data); } else load(); },
    destroy() { clear(); document.removeEventListener('keydown', onKey); host.classList.remove('hv', 'hs', 'is-done', 'is-applied'); host.innerHTML = ''; },
  };
}
