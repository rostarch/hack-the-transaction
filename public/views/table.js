// Table zoom — architectural-plan view of one table, focused on one player.
// mountTable(el, {playerId, getState, onClose}) -> {update(), destroy()}
const SUIT = { s: '♠', h: '♡', d: '♢', c: '♣' }; // hearts/diamonds outlined: no colour besides suspicion
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Math.round(n).toLocaleString('en-US');
const LV = { calm: 'Calm', watch: 'Watch', review: 'Review', hold: 'Hold' };

function ensureCss() {
  for (const f of ['../tokens.css', './views.css']) {
    const href = new URL(f, import.meta.url).pathname;
    if (![...document.querySelectorAll('link[rel=stylesheet]')].some((l) => l.getAttribute('href') === href || l.href.endsWith(href))) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l);
    }
  }
}

const trueCount = (st, tid, tbl) => {
  const c = st.cnt?.[tid]; if (!c) return 0;
  const rem = c.rem ?? tbl?.shoe?.remaining ?? 312;
  return c.rc / Math.max(rem / 52, 0.5);
};

function cardSvg(c, x, y, w, h, cls = '') {
  if (!c) {
    return `<g class="${cls}" transform="translate(${x} ${y})"><rect width="${w}" height="${h}" rx="4" fill="#141414" stroke="rgba(255,255,255,.22)"/>
      <path d="M8 ${h - 8}L${w - 8} 8M8 ${h / 2}L${w / 2} 8M${w / 2} ${h - 8}L${w - 8} ${h / 2}" stroke="rgba(255,255,255,.1)"/></g>`;
  }
  const s = SUIT[c.suit] || '';
  return `<g class="${cls}" transform="translate(${x} ${y})"><rect width="${w}" height="${h}" rx="4" fill="#ededed"/>
    <text class="card-r" x="${w * 0.12}" y="${h * 0.27}" font-size="${h * 0.24}">${esc(c.rank)}</text>
    <text class="card-s" x="${w / 2}" y="${h * 0.82}" font-size="${h * 0.42}" text-anchor="middle" font-family="sans-serif">${s}</text></g>`;
}

function cardRow(cards, cx, y, w, h, maxW, seen, prefix) {
  const n = cards.length; if (!n) return '';
  const step = n > 1 ? Math.min(w + 10, (maxW - w) / (n - 1)) : 0;
  const x0 = cx - (step * (n - 1) + w) / 2;
  return cards.map((c, i) => {
    const k = prefix + i + (c ? c.rank + c.suit : 'x');
    const fresh = !seen.has(k);
    return cardSvg(c, x0 + i * step, y, w, h, fresh ? 'card-in' : '');
  }).join('');
}

function planSvg(tbl, seat, lvl, seen, nowKeys) {
  const cx = 400, top = 70, rx = 350, ry = 400;
  const col = lvl === 'hold' ? 'var(--red)' : lvl === 'watch' || lvl === 'review' ? 'var(--amber)' : 'var(--text)';
  const pos = (k, f) => { const th = ((12 + k * (156 / 6)) * Math.PI) / 180; return [cx - rx * f * Math.cos(th), top + ry * f * Math.sin(th)]; };
  const arc = (f) => { const [x0, y0] = pos(0, f), [x1] = pos(6, f); const a = (12 * Math.PI) / 180; const sx = cx - rx * f, ex = cx + rx * f; void x0; void y0; void x1; void a;
    return `M${sx} ${top}A${rx * f} ${ry * f} 0 0 0 ${ex} ${top}`; };
  let g = `<defs><marker id="ar" markerWidth="6" markerHeight="6" refX="3" refY="3"><path d="M0 3H6" stroke="rgba(255,255,255,.3)"/></marker></defs>`;
  // table outline: straight dealer edge + double curved edge
  g += `<path d="${arc(1)}Z" fill="rgba(255,255,255,.012)" stroke="rgba(255,255,255,.28)"/>`;
  g += `<path d="${arc(0.9)}" fill="none" stroke="rgba(255,255,255,.1)"/>`;
  g += `<path d="${arc(0.62)}" fill="none" stroke="rgba(255,255,255,.07)" stroke-dasharray="2 5"/>`;
  // dimension line along the dealer edge
  g += `<path d="M${cx - rx} ${top - 26}H${cx + rx}M${cx - rx} ${top - 32}v12M${cx + rx} ${top - 32}v12" stroke="rgba(255,255,255,.22)" fill="none"/>`;
  g += `<rect x="${cx - 118}" y="${top - 36}" width="236" height="14" fill="#0a0a0a"/><text class="t-cap" x="${cx}" y="${top - 26}" text-anchor="middle" dominant-baseline="middle">${esc(tbl?.name || 'Table')} · min ${eur(tbl?.minBet || 0)} · max ${eur(tbl?.maxBet || 0)}</text>`;
  // shoe
  const sh = tbl?.shoe || {}, tot = (sh.decks || 6) * 52, frac = Math.max(0, Math.min(1, (sh.remaining ?? tot) / tot));
  g += `<g transform="translate(${cx + rx - 120} ${top + 18})"><rect width="92" height="30" rx="2" fill="none" stroke="rgba(255,255,255,.25)"/><rect x="3" y="3" width="${86 * frac}" height="24" fill="rgba(255,255,255,.1)"/>
    <text class="t-cap" x="0" y="-8">Shoe · ${sh.remaining ?? '–'} / ${tot}</text></g>`;
  // dealer
  const dc = tbl?.dealer?.cards || [];
  g += `<text class="t-cap" x="${cx}" y="${top + 24}" text-anchor="middle">Dealer${tbl?.dealer?.total ? ' · ' + tbl.dealer.total : ''}</text>`;
  g += cardRow(dc, cx, top + 36, 56, 78, 260, seen, 'd');
  // seats
  const seats = tbl?.seats || [];
  let fx = cx, fy = top + 330;
  for (let k = 0; k < 7; k++) {
    const s = seats.find((q) => q && q.seat === k);
    const [x, y] = pos(k, 1.0), [bx, by] = pos(k, 0.8);
    const me = s && seat && s.playerId === seat.playerId;
    if (!s) { g += `<circle cx="${x}" cy="${y}" r="5" fill="none" stroke="rgba(255,255,255,.14)"/><text class="t-cap" x="${x}" y="${y + 20}" text-anchor="middle" opacity=".5">${k + 1}</text>`; continue; }
    const bet = (s.hands || []).reduce((a, h) => a + (h.bet || 0), 0);
    g += `<circle cx="${bx}" cy="${by}" r="${me ? 0 : 17}" fill="none" stroke="rgba(255,255,255,.14)" stroke-dasharray="2 3"/>`;
    if (!me) {
      g += `<circle cx="${x}" cy="${y}" r="7" fill="#0a0a0a" stroke="rgba(255,255,255,.5)"/>`;
      g += `<text class="t-cap" x="${x}" y="${y + 22}" text-anchor="middle" fill="#9a9a9a" style="fill:#9a9a9a">${esc(s.name)}</text>`;
      if (bet) g += `<text x="${bx}" y="${by + 3}" font-size="10" text-anchor="middle" fill="#9a9a9a">${bet}</text>`;
    } else {
      fx = bx; fy = by;
      g += `<circle cx="${x}" cy="${y}" r="11" fill="#0a0a0a" stroke="${col}" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="4" fill="${col}"/>`;
      g += `<text x="${x}" y="${y + 28}" font-size="12" font-weight="500" text-anchor="middle" fill="#ededed">${esc(s.name)}</text>`;
      g += `<text class="t-cap" x="${x}" y="${y + 42}" text-anchor="middle">Seat ${k + 1}</text>`;
      g += `<path id="lead" d="M${x} ${y - 11}L${cx + 160} ${top + 300}" stroke="${col}" stroke-opacity=".5" fill="none" stroke-dasharray="1 3"/>`;
    }
  }
  // focused player's hand(s)
  const hands = seat?.hands || [];
  const hy = top + 232;
  if (!hands.length || !hands.some((h) => h.cards?.length)) {
    g += `<text class="t-cap" x="${cx}" y="${hy + 52}" text-anchor="middle">${esc(seat ? (tbl?.phase === 'betting' ? 'Placing bet' : 'Waiting for cards') : 'Not seated at this table')}</text>`;
  } else {
    const n = hands.length, span = 400 / n;
    hands.forEach((h, i) => {
      const hcx = cx + (i - (n - 1) / 2) * span;
      g += cardRow(h.cards || [], hcx, hy, 68, 96, span - 20, seen, 'h' + i);
      if (h.total) g += `<text x="${hcx}" y="${hy + 122}" font-size="12" text-anchor="middle" fill="#9a9a9a">${h.soft ? 'soft ' : ''}${h.total}</text>`;
    });
  }
  const bet = hands.reduce((a, h) => a + (h.bet || 0), 0);
  if (bet) g += `<g transform="translate(${cx} ${hy + 168})"><circle r="19" fill="none" stroke="${col}" stroke-width="1.2"/><circle r="14" fill="none" stroke="rgba(255,255,255,.2)" stroke-dasharray="2 3"/>
    <text y="4" font-size="12" font-weight="500" text-anchor="middle" fill="#ededed">${bet}</text></g><text class="t-cap" x="${cx + 30}" y="${hy + 172}">Bet</text>`;
  g += `<text class="t-cap" x="28" y="540">${esc(tbl?.roundId || '')} · ${esc(tbl?.phase || '')}</text>`;
  void fx; void fy; void nowKeys;
  return `<svg viewBox="0 0 800 560" preserveAspectRatio="xMidYMid meet">${g}</svg>`;
}

function meterSvg(tc) {
  const lo = -6, hi = 6, X = (v) => ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100;
  let t = ''; for (let v = lo; v <= hi; v++) t += `<line x1="${X(v)}%" x2="${X(v)}%" y1="${v % 2 ? 16 : 12}" y2="22" stroke="rgba(255,255,255,${v === 0 ? .5 : .2})"/>`;
  return `<svg class="ht-meter" preserveAspectRatio="none"><rect x="${X(2)}%" width="${100 - X(2)}%" y="12" height="10" fill="rgba(232,163,61,.16)"/>
    <line x1="0" x2="100%" y1="22" y2="22" stroke="rgba(255,255,255,.3)"/>${t}
    <path d="M0 0" /><g style="transform:translateX(calc(${X(tc)}% - 0px))"><path d="M0 22L-5 12H5Z" fill="${tc >= 2 ? '#e8a33d' : '#ededed'}" transform="translate(0 -2)"/></g>
    <text x="0" y="33" font-size="9" fill="#6b6b6b">−6</text><text x="50%" y="33" font-size="9" fill="#6b6b6b" text-anchor="middle">0</text><text x="${X(2)}%" y="33" font-size="9" fill="#e8a33d" text-anchor="middle">+2</text><text x="100%" y="33" font-size="9" fill="#6b6b6b" text-anchor="end">+6</text></svg>`;
}

function betChart(hist) {
  if (hist.length < 2) return `<div class="ht-empty" style="position:absolute;inset:auto 0 40% 0">Collecting bets…</div>`;
  const n = hist.length, W = 1000, H = 150, top = 38, max = Math.max(...hist.map((h) => h.amt), 1);
  const cw = W / n, bw = cw * 0.56;
  let g = '';
  hist.forEach((h, i) => {
    const hot = h.tc >= 2, x = i * cw;
    if (hot) g += `<rect x="${x}" y="0" width="${cw}" height="${H}" fill="rgba(232,163,61,.09)"/>`;
    const bh = (h.amt / max) * (H - top - 6);
    g += `<rect x="${x + (cw - bw) / 2}" y="${H - bh}" width="${bw}" height="${bh}" fill="${hot ? '#e8a33d' : '#3a3a3a'}"/>`;
  });
  const ty = (v) => 30 - (Math.max(-6, Math.min(6, v)) + 6) / 12 * 28;
  const line = hist.map((h, i) => `${i ? 'L' : 'M'}${i * cw + cw / 2} ${ty(h.tc)}`).join('');
  g += `<line x1="0" x2="${W}" y1="${ty(2)}" y2="${ty(2)}" stroke="rgba(232,163,61,.5)" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>`;
  g += `<path d="${line}" fill="none" stroke="#9a9a9a" stroke-width="1.2" vector-effect="non-scaling-stroke"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}</svg>
    <span class="lab" style="top:0;left:0;color:#9a9a9a">Deck heat ↑</span><span class="lab" style="bottom:0;left:0;mix-blend-mode:difference">Bet size ↑</span>`;
}

export function mountTable(host, { playerId, getState, onClose } = {}) {
  ensureCss();
  host.classList.add('hv');
  host.innerHTML = `<div class="hv-head"><button class="hv-back" type="button"><span>←</span> Floor <span class="kbd">ESC</span></button>
      <div class="hv-title"><span class="cap">Table</span><b data-r="name"></b></div><div class="hv-sp"></div><div class="hv-meta" data-r="meta"></div></div>
    <div class="ht-body"><div class="ht-plan" data-r="plan"></div><div class="ht-side" data-r="side"></div>
      <div class="ht-ev"><div data-r="heat"></div><div data-r="bets"></div><div data-r="ratio"></div></div></div>`;
  const q = (r) => host.querySelector(`[data-r=${r}]`);
  host.querySelector('.hv-back').onclick = () => onClose?.();
  const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
  document.addEventListener('keydown', onKey);
  const seen = new Set(); let sampled = [], lastSample = null, lastTid = null;

  function update() {
    const st = getState() || {};
    const tbls = Object.values(st.tbl || {});
    const tbl = tbls.find((t) => (t.seats || []).some((s) => s && s.playerId === playerId)) || tbls.find((t) => t.id === lastTid) || tbls[0];
    if (!tbl) { q('plan').innerHTML = '<div class="ht-empty">No table data yet…</div>'; return; }
    lastTid = tbl.id;
    const seat = (tbl.seats || []).find((s) => s && s.playerId === playerId);
    const su = st.susp?.[playerId];
    const lvl = su?.level || 'calm', score = Math.round(su?.score ?? 0);
    host.dataset.lv = lvl;
    const name = seat?.name || su?.name || playerId;
    q('name').textContent = name;
    q('meta').textContent = `${tbl.name || tbl.id} · seat ${seat ? seat.seat + 1 : '–'} · ${su?.hands ?? 0} hands`;

    // bets vs heat: prefer host-provided history, else sample ourselves
    const tc = trueCount(st, tbl.id, tbl);
    let hist = st.bets?.[playerId];
    if (!hist) {
      const bet = seat?.hands?.[0]?.bet || 0;
      if (bet && tbl.roundId !== lastSample) { lastSample = tbl.roundId; sampled.push({ amt: bet, tc }); if (sampled.length > 40) sampled.shift(); }
      hist = sampled;
    }
    hist = hist.slice(-40);

    q('plan').innerHTML = planSvg(tbl, seat, lvl, seen);
    // remember cards drawn so only new ones animate
    q('plan').querySelectorAll('.card-in').forEach(() => {});
    markSeen(tbl, seat);

    // side
    const reasons = [...(su?.reasons || [])].sort((a, b) => b.strength - a.strength);
    const hs = su?.history || [];
    const spark = hs.length > 1 ? `<svg class="ht-spark" viewBox="0 0 100 36" preserveAspectRatio="none"><line x1="0" x2="100" y1="${36 - 0.4 * 34 - 1}" y2="${36 - 0.4 * 34 - 1}" stroke="rgba(255,255,255,.1)" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"/><path d="${hs.map((v, i) => `${i ? 'L' : 'M'}${(i / (hs.length - 1)) * 100} ${35 - (v / 100) * 34}`).join('')}" fill="none" stroke="${lvl === 'hold' ? '#e5484d' : lvl === 'calm' ? '#9a9a9a' : '#e8a33d'}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>` : '';
    q('side').innerHTML = `<div class="cap">Suspicion</div>
      <div class="ht-score"><div class="fig">${String(score).padStart(2, '0')}</div><div class="lvl"><b>${LV[lvl]}</b><span class="hv-meta">of 100 · hold at 85</span></div></div>${spark}
      ${reasons.length ? `<ul class="ht-reasons">${reasons.map((r) => `<li class="${r.strength >= 0.5 ? 'on' : ''}"><span class="l">${esc(r.label)}</span><span class="s">${Math.round(r.strength * 100)}%</span>
        <span class="d">${esc(r.detail)}</span><span class="bar"><i style="width:${Math.round(r.strength * 100)}%"></i></span></li>`).join('')}</ul>`
        : '<div class="ht-empty">No signals yet. He looks like everyone else.</div>'}`;

    // evidence
    const hot = tc >= 2;
    q('heat').innerHTML = `<div class="cap">Deck heat · Hi-Lo true count</div><div class="ht-tc num ${hot ? 'hot' : ''}">${tc > 0 ? '+' : tc < 0 ? '−' : ''}${Math.abs(tc).toFixed(1)}</div>
      <div class="ht-cap-hot ${hot ? 'hot' : ''}">${hot ? 'Deck favours the player' : tc <= -2 ? 'Deck favours the house' : 'Deck is neutral'}</div>${meterSvg(tc)}`;
    q('bets').innerHTML = `<div class="cap">His bet vs deck heat · last ${hist.length || 0} hands</div><div class="ht-chart">${betChart(hist)}</div>`;
    const H = hist.filter((h) => h.tc >= 2), C = hist.filter((h) => h.tc < 2);
    const avg = (a) => (a.length ? a.reduce((s, h) => s + h.amt, 0) / a.length : 0);
    const ratio = H.length && C.length && avg(C) > 0 ? avg(H) / avg(C) : null;
    q('ratio').innerHTML = `<div class="cap">Bet when hot ÷ cold</div><div class="ht-ratio num ${ratio >= 2 ? 'hot' : ''}">${ratio ? ratio.toFixed(1) + '×' : '—'}</div>
      <div class="sub">${ratio ? `<b>${eur(avg(H))}</b> when hot<br><b>${eur(avg(C))}</b> when cold` : 'Needs hot and cold hands'}<br>A casual player stays near 1×.</div>`;
  }

  function markSeen(tbl, seat) {
    seen.clear();
    (tbl.dealer?.cards || []).forEach((c, i) => seen.add('d' + i + (c ? c.rank + c.suit : 'x')));
    (seat?.hands || []).forEach((h, hi) => (h.cards || []).forEach((c, i) => seen.add('h' + hi + i + (c ? c.rank + c.suit : 'x'))));
  }

  update();
  return { update, destroy() { document.removeEventListener('keydown', onKey); host.innerHTML = ''; host.classList.remove('hv'); delete host.dataset.lv; } };
}
