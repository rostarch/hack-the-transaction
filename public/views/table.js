// Live table view with all hands and evidence for the selected player.
// mountTable(el, {playerId, getState, onClose}) -> {update(), destroy()}
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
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

function cardRow(cards) {
  return `<div class="ht-hand">${cards.map((card) => {
    if (!card) return '<span class="ht-card ht-card-back" aria-label="Face-down card">◆</span>';
    const red = card.suit === 'h' || card.suit === 'd';
    return `<span class="ht-card${red ? ' ht-card-red' : ''}"><b>${esc(card.rank)}</b><span>${SUIT[card.suit] || ''}</span></span>`;
  }).join('')}</div>`;
}

function tableLayout(tbl, playerId, level) {
  const seatBoxes = Array.from({ length: 7 }, (_, index) => {
    const seat = tbl.seats?.find((entry) => entry?.seat === index);
    const hands = (seat?.hands || []).filter((hand) => hand.cards?.length);
    const focused = seat && seat.playerId === playerId;
    const flagged = focused && level !== 'calm';
    const active = tbl.turn?.seat === index;
    return `<section class="ht-seat${focused ? ' focused' : ''}${flagged ? ' flagged' : ''}${active ? ' active' : ''}">
      <div class="ht-seat-name"><span>Seat ${index + 1}</span> <b>${esc(seat?.name || 'Open')}</b></div>
      ${hands.length ? hands.map((hand) => cardRow(hand.cards)).join('') : '<span class="ht-no-cards">—</span>'}
    </section>`;
  });
  const dealer = tbl.dealer?.cards || [];
  const shoe = tbl.shoe;
  const limits = tbl.minBet && tbl.maxBet ? `${eur(tbl.minBet)}–${eur(tbl.maxBet)} bets` : '';
  return `<div class="ht-felt">
    <div class="ht-round">${esc(tbl.roundId || '')} · ${esc(tbl.phase || '')}</div>
    <div class="ht-round ht-limits">${limits}${shoe ? ` · Shoe ${shoe.remaining}/${shoe.decks * 52}` : ''}</div>
    <section class="ht-dealer"><b>Dealer${tbl.dealer?.total ? ` · ${tbl.dealer.total}` : ''}</b>${dealer.length ? cardRow(dealer) : '<span class="ht-no-cards">—</span>'}</section>
    <div class="ht-seats">${seatBoxes.join('')}</div>
  </div>`;
}

function meterSvg(tc) {
  const lo = -6, hi = 6, X = (v) => ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100;
  let t = ''; for (let v = lo; v <= hi; v++) t += `<line x1="${X(v)}%" x2="${X(v)}%" y1="${v % 2 ? 16 : 12}" y2="22" stroke="var(--line)" stroke-width="2"/>`;
  return `<svg class="ht-meter" preserveAspectRatio="none"><rect x="${X(2)}%" width="${100 - X(2)}%" y="12" height="10" fill="rgba(var(--coral-rgb),.16)"/>
    <line x1="0" x2="100%" y1="22" y2="22" stroke="var(--line)" stroke-width="2"/>${t}
    <g style="transform:translateX(calc(${X(tc)}% - 0px))"><path d="M0 22L-5 12H5Z" fill="${tc >= 2 ? 'var(--coral)' : 'var(--text)'}" transform="translate(0 -2)"/></g>
    <text x="0" y="33" font-size="9" fill="var(--g3)">−6</text><text x="50%" y="33" font-size="9" fill="var(--g3)" text-anchor="middle">0</text><text x="${X(2)}%" y="33" font-size="9" fill="var(--coral)" text-anchor="middle">+2</text><text x="100%" y="33" font-size="9" fill="var(--g3)" text-anchor="end">+6</text></svg>`;
}

function betChart(hist) {
  if (hist.length < 2) return `<div class="ht-empty" style="position:absolute;inset:auto 0 40% 0">Collecting bets…</div>`;
  const n = hist.length, W = 1000, H = 150, top = 38, max = Math.max(...hist.map((h) => h.amt), 1);
  const cw = W / n, bw = cw * 0.56;
  let g = '';
  hist.forEach((h, i) => {
    const hot = h.tc >= 2, x = i * cw;
    if (hot) g += `<rect x="${x}" y="0" width="${cw}" height="${H}" fill="rgba(var(--coral-rgb),.09)"/>`;
    const bh = (h.amt / max) * (H - top - 6);
    g += `<rect x="${x + (cw - bw) / 2}" y="${H - bh}" width="${bw}" height="${bh}" fill="${hot ? 'var(--coral)' : 'var(--g3)'}"/>`;
  });
  const ty = (v) => 30 - (Math.max(-6, Math.min(6, v)) + 6) / 12 * 28;
  const line = hist.map((h, i) => `${i ? 'L' : 'M'}${i * cw + cw / 2} ${ty(h.tc)}`).join('');
  g += `<line x1="0" x2="${W}" y1="${ty(2)}" y2="${ty(2)}" stroke="rgba(var(--coral-rgb),.5)" stroke-width="2" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>`;
  g += `<path d="${line}" fill="none" stroke="var(--g3)" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}</svg>
    <span class="lab" style="top:0;left:0;color:var(--g3)">Deck heat ↑</span><span class="lab" style="top:42px;left:0">Bet size ↑</span>`;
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
  let sampled = [], lastSample = null, lastTid = null;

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

    q('plan').innerHTML = tableLayout(tbl, playerId, lvl);

    // side
    const reasons = [...(su?.reasons || [])].sort((a, b) => b.strength - a.strength);
    const hs = su?.history || [];
    const spark = hs.length > 1 ? `<svg class="ht-spark" viewBox="0 0 100 36" preserveAspectRatio="none"><line x1="0" x2="100" y1="${36 - 0.4 * 34 - 1}" y2="${36 - 0.4 * 34 - 1}" stroke="var(--line)" stroke-width="2" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"/><path d="${hs.map((v, i) => `${i ? 'L' : 'M'}${(i / (hs.length - 1)) * 100} ${35 - (v / 100) * 34}`).join('')}" fill="none" stroke="${lvl === 'calm' ? 'var(--g3)' : 'var(--coral)'}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>` : '';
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

  update();
  return { update, destroy() { document.removeEventListener('keydown', onKey); host.innerHTML = ''; host.classList.remove('hv'); delete host.dataset.lv; } };
}
