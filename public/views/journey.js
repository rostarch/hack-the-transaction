// Journey — one horizontal timeline: deposit → play → cash-out. mountJourney(el,{playerId,onClose}) -> {update(data?),destroy()}
const FIXTURE = {"player": {"playerId": "p_marco_92", "name": "marco_92", "tableId": "t1", "seat": 5, "joinedT": 1200}, "score": 90, "level": "hold", "hands": 80, "steps": [{"t": 1200, "hand": 0, "kind": "deposit", "title": "Deposit \u20ac2,500 by card", "detail": "New account, first minute", "amountEur": 2500, "stripe": {"paymentIntentId": "pi_3UjHZ2K2Q1cq4Uy41OBUOUsY", "dashboardUrl": "https://dashboard.stripe.com/acct_1UisvJK2Q1cq4Uy4/test/payments/pi_3UjHZ2K2Q1cq4Uy41OBUOUsY"}, "obp": {"backend": "sandbox", "bankId": "houseedge01", "counterpartyBankId": null, "transactionIds": ["603a0567-18c2-4a98-b44d-9e91d9f15593"]}}, {"t": 1250, "hand": 0, "kind": "signal", "id": "deposit", "title": "Large first deposit on a brand-new account", "detail": "First deposit of \u20ac2500 within a minute", "strength": 0.8}, {"t": 9000, "hand": 9, "kind": "signal", "id": "timing", "title": "Reacts like a metronome", "detail": "decision times vary \u00b19% (humans \u00b160%)", "strength": 1}, {"t": 13000, "hand": 14, "kind": "level", "level": "watch", "score": 40, "title": "Moved to WATCH"}, {"t": 26000, "hand": 27, "kind": "level", "level": "review", "score": 73, "title": "Moved to REVIEW"}, {"t": 30000, "hand": 31, "kind": "signal", "id": "accuracy", "title": "Plays like a textbook: 100% perfect", "detail": "100% vs typical 88%", "strength": 1}, {"t": 42000, "hand": 44, "kind": "signal", "id": "bet_count", "title": "Bets big only when the deck favours him", "detail": "bets 3.1\u00d7 more when the deck is hot", "strength": 0.62}, {"t": 55000, "hand": 57, "kind": "level", "level": "hold", "score": 85, "title": "Moved to HOLD"}, {"t": 80000, "hand": 80, "kind": "hold", "title": "Cash-out \u20ac2,075 held", "detail": "Authorised in Stripe, not captured. Bank transfer to Lumen Neobank (LT) not sent.", "amountEur": 2075, "risk": 90, "stripe": {"paymentIntentId": "pi_3UjHthK2Q1cq4Uy40e8Tc7ay", "dashboardUrl": "https://dashboard.stripe.com/acct_1UisvJK2Q1cq4Uy4/test/payments/pi_3UjHthK2Q1cq4Uy40e8Tc7ay"}, "obp": {"backend": "sandbox", "bankId": "houseedge01", "counterpartyBankId": "lumenneo01", "transactionIds": []}}]};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Math.round(n).toLocaleString('en-US');
const LV = { calm: 'Calm', watch: 'Watch', review: 'Review', hold: 'Hold' };
const TH = [['watch', 40], ['review', 70], ['hold', 85]];
const safeUrl = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : null);

function ensureCss() {
  for (const f of ['../tokens.css', './views.css']) {
    const href = new URL(f, import.meta.url).pathname;
    if (![...document.querySelectorAll('link[rel=stylesheet]')].some((l) => l.href.endsWith(href))) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l);
    }
  }
}

// Fritsch–Carlson monotone cubic through [x,y] points -> evaluator + svg path
function monotone(pts) {
  const n = pts.length, dx = [], m = [], t = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0] || 1e-6; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
  if (n > 1) { t[0] = m[0]; t[n - 1] = m[n - 2]; }
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (m[i] === 0) { t[i] = t[i + 1] = 0; continue; } const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b; if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; } }
  const at = (x) => {
    if (n === 1) return pts[0][1];
    if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (x > pts[i + 1][0]) i++;
    const h = dx[i], s = (x - pts[i][0]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * pts[i][1] + (s3 - 2 * s2 + s) * h * t[i] + (-2 * s3 + 3 * s2) * pts[i + 1][1] + (s3 - s2) * h * t[i + 1];
  };
  return at;
}

export function mountJourney(host, { playerId, onClose } = {}) {
  ensureCss();
  host.classList.add('hv');
  host.innerHTML = `<div class="hv-head"><button class="hv-back" type="button"><span>←</span> Back <span class="kbd">ESC</span></button>
      <div class="hv-title"><span class="cap">Journey</span><b data-r="name"></b></div><div class="hv-meta" data-r="meta"></div><div class="hv-sp"></div>
      <button class="hj-replay" type="button" data-r="replay">↻ Replay <span class="kbd">R</span></button><div class="hj-score" data-r="score"></div></div>
    <div class="hj-body"><div class="hj-stage" data-r="stage"></div><div class="hj-end" data-r="end"></div></div>`;
  const q = (r) => host.querySelector(`[data-r=${r}]`);
  host.querySelector('.hv-back').onclick = () => onClose?.();
  let data = null, raf = 0, destroyed = false, animatedFor = null, lastSig = '';
  const onKey = (e) => { if (e.key === 'Escape') onClose?.(); if (e.key === 'r' || e.key === 'R') play(); };
  document.addEventListener('keydown', onKey);
  q('replay').onclick = () => play();
  const ro = new ResizeObserver(() => { if (data) render(curP); });
  ro.observe(q('stage'));

  async function load() {
    try { const r = await fetch(`/api/journey/${encodeURIComponent(playerId)}`); if (!r.ok) throw 0; return await r.json(); }
    catch { return FIXTURE; }
  }

  let geo = null, curP = Infinity;
  function render(p, keep) {
    const d = data, steps = d.steps || [];
    const lvl = d.level || 'calm';
    host.dataset.lv = lvl;
    q('name').textContent = d.player?.name || playerId;
    q('meta').textContent = `${d.player?.tableId || ''} · seat ${(d.player?.seat ?? 0) + 1} · ${d.hands ?? 0} hands`;
    q('score').innerHTML = `<div class="fig">${String(Math.round(d.score ?? 0)).padStart(2, '0')}</div><b>${LV[lvl] || lvl}</b>`;

    const stage = q('stage'), W = stage.clientWidth || 1200;
    const padL = 84, padR = 56, maxHand = Math.max(d.hands || 0, ...steps.map((s) => s.hand || 0), 1);
    const xOf = (h) => padL + (h / maxHand) * (W - padL - padR);
    // label rows (greedy, earliest nearest the chart)
    const labels = steps.filter((s) => s.kind === 'deposit' || s.kind === 'signal' || s.kind === 'cashout');
    const rowEnd = [], LW = 224, GAP = 14;
    labels.forEach((s) => {
      const x = xOf(s.hand), right = x + LW > W - 8;
      const l = right ? x - LW : x; let r = 0;
      while (rowEnd[r] !== undefined && rowEnd[r] > l - GAP) r++;
      rowEnd[r] = l + LW; s._r = r; s._right = right; s._x = x;
    });
    const rows = Math.max(rowEnd.length, 1), RH = 100, labH = rows * RH + 16, chH = 250, axH = 40, H = labH + chH + axH;
    stage.style.height = H + 'px';
    const yT = labH + 10, yB = labH + chH - 10, yOf = (s) => yB - (s / 100) * (yB - yT);

    // risk curve points
    let pts = d.series?.length ? d.series.map((q2) => [q2.hand, q2.score]) : [[0, 0]];
    if (!d.series?.length) {
      for (const s of steps) if (s.kind === 'level' || s.kind === 'hold') pts.push([s.hand, s.kind === 'hold' ? s.risk ?? d.score : s.score]);
      if (pts.length === 1) pts.push([Math.max(d.hands || 1, 1), d.score || 0]);
      pts.sort((a, b) => a[0] - b[0]);
      pts = pts.filter((q2, i) => i === 0 || q2[0] > pts[i - 1][0]);
    }
    const at = monotone(pts), x0 = 0, x1 = pts[pts.length - 1][0];
    const N = 120, samples = Array.from({ length: N + 1 }, (_, i) => { const h = x0 + ((x1 - x0) * i) / N; return [xOf(h), yOf(Math.max(0, Math.min(100, at(h))))]; });
    const line = samples.map((s, i) => (i ? 'L' : 'M') + s[0].toFixed(1) + ' ' + s[1].toFixed(1)).join('');
    const area = line + `L${samples[N][0]} ${yB}L${samples[0][0]} ${yB}Z`;
    const stop = (v) => ((yB - yOf(v)) / (yB - yT)).toFixed(3);
    const held = steps.find((s) => s.kind === 'hold'), cash = steps.find((s) => s.kind === 'cashout');
    const endStep = held || cash, xEnd = xOf(endStep ? endStep.hand : x1);

    let svg = `<defs><linearGradient id="hjg" gradientUnits="userSpaceOnUse" x1="0" y1="${yB}" x2="0" y2="${yT}">
      <stop offset="0" stop-color="var(--g3)"/><stop offset="${stop(40)}" stop-color="var(--g3)"/><stop offset="${stop(40)}" stop-color="var(--coral)"/>
      <stop offset="${stop(85)}" stop-color="var(--coral)"/><stop offset="${stop(85)}" stop-color="var(--coral)"/><stop offset="1" stop-color="var(--coral)"/></linearGradient>
      <clipPath id="hjc"><rect id="hjclip" x="0" y="0" width="0" height="${H}"/></clipPath></defs>`;
    for (const [nm, v] of TH) svg += `<line x1="${padL - 8}" x2="${W - padR + 20}" y1="${yOf(v)}" y2="${yOf(v)}" stroke="var(--line)" stroke-width="2" stroke-dasharray="${nm === 'hold' ? '' : '2 5'}"/>`;
    svg += `<line x1="${padL - 8}" x2="${W - padR + 20}" y1="${yB}" y2="${yB}" stroke="var(--line)" stroke-width="2"/>`;
    for (let h = 0; h <= maxHand; h += maxHand > 120 ? 20 : 10) svg += `<line x1="${xOf(h)}" x2="${xOf(h)}" y1="${yB}" y2="${yB + 5}" stroke="var(--line)" stroke-width="2"/><text class="t-cap" x="${xOf(h)}" y="${yB + 20}" text-anchor="middle">${h}</text>`;
    svg += `<text class="t-cap" x="${padL - 8}" y="${yB + 34}">Hands played →</text>`;
    svg += `<g clip-path="url(#hjc)"><path d="${area}" fill="url(#hjg)" fill-opacity=".1"/><path d="${line}" fill="none" stroke="url(#hjg)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></g>`;
    // leaders + dots
    let html = '';
    for (const [nm, v] of TH) html += `<div class="hj-th" data-th="${v}" style="top:${yOf(v) - 4}px;width:${padL - 14}px;text-align:right">${nm.toUpperCase()} ${v}</div>`;
    for (const s of labels) {
      const x = s._x, top = labH - (s._r + 1) * RH + 8;
      const yy = s.kind === 'signal' ? yOf(Math.max(0, Math.min(100, at(s.hand)))) : yB;
      svg += `<g class="hj-el" data-dim=".3" data-h="${s.hand}" opacity=".3"><line x1="${x}" x2="${x}" y1="${top + RH - 14}" y2="${yy}" stroke="var(--line)" stroke-width="2" stroke-dasharray="1 3"/>
        <circle cx="${x}" cy="${yy}" r="${s.kind === 'signal' ? 4 : 3.5}" fill="${s.kind === 'signal' ? 'var(--coral)' : 'var(--text)'}"/>${s.kind === 'signal' ? `<circle cx="${x}" cy="${yy}" r="8" fill="none" stroke="var(--coral)" stroke-width="2" stroke-opacity=".5"/>` : ''}</g>`;
      const link = s.kind !== 'signal' && safeUrl(s.stripe?.dashboardUrl);
      html += `<div class="hj-lab ${s.kind === 'signal' ? 'sig' : ''} ${s._right ? 'r' : ''}" data-h="${s.hand}" style="top:${top}px;left:${s._right ? x - LW : x}px">
        <div class="k"><i></i>${s.kind === 'signal' ? 'Signal · hand ' + s.hand : s.kind === 'deposit' ? 'Deposit' : 'Cash-out'}</div><div class="ti">${esc(s.title)}</div><div class="de">${esc(s.detail)}</div>
        ${s.kind === 'signal' ? `<div class="st"><i style="width:${Math.round((s.strength ?? 0) * 100)}%"></i></div>` : link ? `<div class="de"><a href="${esc(link)}" target="_blank" rel="noopener">Stripe ↗</a></div>` : ''}</div>`;
    }
    for (const s of steps.filter((q2) => q2.kind === 'level')) {
      const x = xOf(s.hand), y = yOf(s.score), c = s.level === 'hold' ? 'var(--coral)' : 'var(--coral)';
      svg += `<g class="hj-el" data-h="${s.hand}" opacity="0"><circle cx="${x}" cy="${y}" r="5.5" fill="var(--surface)" stroke="${c}" stroke-width="2"/></g>`;
      html += `<div class="hj-cap lv ${s.level === 'hold' ? 'rd' : 'am'}" data-h="${s.hand}" style="left:${x + 11}px;top:${y + 4}px">${esc(s.level)} · hand ${s.hand}</div>`;
    }
    if (endStep) {
      const hot = !!held, c = hot ? 'var(--coral)' : 'var(--g3)', ye = yOf(Math.min(100, held?.risk ?? d.score ?? 0));
      svg += `<g class="hj-el" data-h="${endStep.hand}" opacity="0"><line x1="${xEnd}" x2="${xEnd}" y1="${yT - 6}" y2="${yB}" stroke="${c}" stroke-width="2" stroke-opacity=".6"/><circle cx="${xEnd}" cy="${ye}" r="6" fill="${c}"/>${hot ? `<circle class="pulse" cx="${xEnd}" cy="${ye}" r="6" fill="none" stroke="${c}" stroke-width="2"/>` : ''}</g>`;
      html += `<div class="hj-cap lv ${hot ? 'rd' : ''}" data-h="${endStep.hand}" style="right:${W - xEnd + 10}px;top:${yT - 4}px;text-align:right">${hot ? 'Cash-out held · ' + eur(endStep.amountEur) : 'Cash-out ' + eur(endStep.amountEur)}</div>`;
    } else {
      const xl = xOf(x1), yl = yOf(Math.min(100, d.score ?? 0));
      svg += `<g class="hj-el" data-h="${x1}" opacity="0"><circle cx="${xl}" cy="${yl}" r="4" fill="var(--text)"/><circle class="pulse" cx="${xl}" cy="${yl}" r="4" fill="none" stroke="var(--text)" stroke-width="2"/></g>`;
      html += `<div class="hj-cap" style="left:${xl + 12}px;top:${yl - 4}px">Live · in play</div>`;
    }
    svg += `<g id="hjph" opacity="0"><line x1="0" x2="0" y1="${yT - 6}" y2="${yB}" stroke="var(--line)" stroke-width="2"/><text class="t-cap" x="6" y="${yT + 4}" id="hjpt"></text></g>`;
    stage.innerHTML = `<svg>${svg}</svg>${html}`;
    geo = { xOf, maxHand, W, H, yT };
    setProgress(p);
    renderEnd();
  }

  function setProgress(p) {
    curP = p;
    const stage = q('stage'), { xOf, maxHand, W, H } = geo;
    const full = p >= maxHand + 0.001, cx = full ? W + 40 : xOf(Math.max(0, p));
    stage.querySelector('#hjclip')?.setAttribute('width', cx);
    stage.querySelectorAll('[data-h]').forEach((e) => {
      const lit = Number(e.dataset.h) <= p + 1e-6;
      e.classList.toggle('lit', lit);
      if (e.classList.contains('hj-el')) e.setAttribute('opacity', lit ? 1 : e.dataset.dim || 0);
    });
    stage.querySelectorAll('.hj-th').forEach((e) => {
      const v = Number(e.dataset.th), sc = full ? data.score : sampleScore(p);
      const lit = sc >= v; e.classList.toggle('am', lit && v < 85); e.classList.toggle('rd', lit && v >= 85);
    });
    const ph = stage.querySelector('#hjph');
    if (ph) { ph.setAttribute('opacity', full ? 0 : 1); ph.setAttribute('transform', `translate(${cx} 0)`); const t = stage.querySelector('#hjpt'); if (t) t.textContent = 'HAND ' + Math.floor(p); }
    void H;
  }
  function sampleScore(p) {
    let sc = 0; for (const s of data.steps || []) if ((s.kind === 'level' && s.hand <= p) || (s.kind === 'hold' && s.hand <= p)) sc = Math.max(sc, s.score ?? s.risk ?? 0);
    return sc;
  }

  function renderEnd() {
    const steps = data.steps || [], held = steps.find((s) => s.kind === 'hold'), cash = steps.find((s) => s.kind === 'cashout'), dep = steps.find((s) => s.kind === 'deposit');
    const e = held || cash, o = e?.obp || {}, st = e?.stripe, url = safeUrl(st?.dashboardUrl), durl = safeUrl(dep?.stripe?.dashboardUrl);
    if (!e) {
      q('end').innerHTML = `<div><div class="cap">Cash-out</div><div class="hj-amt dim" style="color:var(--g3)">—</div><p>Still playing. The journey ends here when he asks for his money.</p></div><div></div><div></div>`;
      return;
    }
    const bad = !!held;
    q('end').innerHTML = `
      <div><div class="cap">${bad ? 'Cash-out · held' : 'Cash-out'}</div><div class="hj-amt ${bad ? 'held' : ''}">${eur(e.amountEur)}</div>
        <p>${esc(e.detail)}</p></div>
      <div><div class="cap">Stripe</div><div class="ti" style="font-size:14px">${bad ? 'Authorised, not captured' : 'Captured'}</div>
        <div class="id">${esc(st?.paymentIntentId || '—')}</div>
        <a class="hj-btn ${url ? '' : 'off'}" ${url ? `href="${esc(url)}" target="_blank" rel="noopener"` : ''}>View in Stripe ↗</a>
        ${durl ? `<a class="tiny" href="${esc(durl)}" target="_blank" rel="noopener" style="margin-top:auto">Deposit ${esc(dep.stripe.paymentIntentId)} ↗</a>` : ''}</div>
      <div><div class="cap">Bank · Open Bank Project <span class="dim">· ${esc(o.backend || '')}</span></div>
        <div class="hj-bank"><div class="node"><small>From</small>${esc(o.bankId || '—')}</div>
          <div class="wire"><svg preserveAspectRatio="none"><line x1="0" x2="100%" y1="18" y2="18" stroke="${bad ? 'var(--coral)' : 'var(--g3)'}" stroke-width="2" stroke-dasharray="${bad ? '4 4' : ''}"/>${bad ? '<path d="M50% 11l0 0" /><g transform="translate(0 0)"><path d="M0 0" /></g>' : ''}</svg>${bad ? '<em>✕ transfer not sent</em>' : ''}</div>
          <div class="node ${bad ? 'off' : ''}"><small>To</small>${esc(o.counterpartyBankId || '—')}</div></div>
        <div class="tiny">${bad ? 'The money never left houseedge01.' : (o.transactionIds || []).map(esc).join(', ')}</div></div>`;
  }

  function play() {
    cancelAnimationFrame(raf); if (!data) return;
    const max = geo?.maxHand || 1, dur = 7000, t0 = performance.now();
    const tick = (now) => {
      if (destroyed) return;
      const k = Math.min(1, (now - t0) / dur), e = k < 1 ? 1 - Math.pow(1 - k, 1.6) : 1;
      setProgress(k >= 1 ? Infinity : e * max);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    setProgress(0); raf = requestAnimationFrame(tick);
  }

  async function update(next) {
    data = next || (await load());
    if (destroyed) return;
    const sig = JSON.stringify(data.steps?.length) + data.score + data.level;
    const first = animatedFor === null;
    render(first ? 0 : Infinity);
    if (first) { animatedFor = playerId; play(); }
    lastSig = sig;
  }
  void lastSig;
  update();
  return { update, destroy() { destroyed = true; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('keydown', onKey); host.innerHTML = ''; host.classList.remove('hv'); delete host.dataset.lv; } };
}
