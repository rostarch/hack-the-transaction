// Beat 1 (hook: snowy casino, ported from public/experiments/intro.html) + Beat 2 (the live table) — C11A.
// mount(bus) is called by story.js. Nothing here is interactive: the presenter only scrolls.
const MARCO = 'marco_92';
const isMarco = (id, name) => name === MARCO || id === 'p_' + MARCO;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const HILO = (r) => (['2', '3', '4', '5', '6'].includes(r) ? 1 : ['10', 'J', 'Q', 'K', 'A'].includes(r) ? -1 : 0);

export function mount(bus) {
  beat1(bus);
  const table = beat2Table(bus);
  beat2Chart(bus);
  beat2Signals(bus);
  // sub-steps of beat 2 follow scroll progress (snap points at p = 0, .2, .4, .6, .8, 1)
  const stage = document.querySelector('.b2-stage');
  bus.progress('beat2', (p) => {
    const step = p < 0.1 ? 0 : p < 0.3 ? 1 : p < 0.5 ? 2 : 3;
    if (stage.dataset.step !== String(step)) stage.dataset.step = step;
    table.onStep?.(step); bus._b2p = p; bus._b2sig?.(p);
  });
}

/* ---------------- Beat 1: photo + gentle snow ---------------- */
function beat1(bus) {
  const canvas = bus.el('b1snow'); if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const photo = new Image(); photo.src = '/experiments/assets/casino-snow.png';
  let W = 0, H = 0, DPR = 1, snow = [], visible = true, t = 0, last = performance.now();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const spawn = (any) => { const z = 0.15 + Math.random() ** 1.6 * 0.85; return { x: Math.random() * W, y: any ? Math.random() * H : -10, z, ph: Math.random() * 6.28 }; };
  function layout() {
    DPR = Math.min(2, devicePixelRatio || 1); W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    snow = Array.from({ length: reduce ? 200 : Math.round(clamp(W * H / 1400, 400, 1100)) }, () => spawn(true));
  }
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    if (visible) {
      ctx.clearRect(0, 0, W, H);
      if (photo.naturalWidth) { // "cover", slow breathing push-in like the intro
        const zoom = 1.03 + 0.012 * Math.sin(t * 0.18);
        const s = Math.max(W / photo.width, H / photo.height) * zoom, w = photo.width * s, h = photo.height * s;
        ctx.drawImage(photo, (W - w) / 2, (H - h) * 0.6, w, h);
      }
      for (const p of snow) {
        p.x += (Math.sin(t * 0.7 + p.ph) * 14 * p.z + 10) * dt; p.y += (28 + 70 * p.z) * dt;
        if (p.y > H + 10) Object.assign(p, spawn(false)); if (p.x > W + 10) p.x = -10;
        ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * p.z})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, 0.7 + p.z * 2.3, 0, 6.283); ctx.fill();
      }
    }
    requestAnimationFrame(frame);
  }
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas);
  addEventListener('resize', layout); layout(); requestAnimationFrame(frame);
}

/* story-only copy of deal pacing: never stalls on a round that didn't settle */
  function storyDealShow({ onApply, cardMs = 1000, holeMs = 1000, gapMs = 2000 } = {}) {
    const tables = new Map();
    const wait = (ev) => ev.type === 'card' ? cardMs : ev.type === 'hole_reveal' ? holeMs : ev.type === 'settle' ? gapMs : 30;
    function arm(tid) {
      const st = tables.get(tid); if (!st || st.timer) return;
      if (!st.cur) { if (!st.latest) return; st.cur = { id: st.latest.id, i: 0 }; }
      const r = st.rounds.get(st.cur.id);
      if (!r) { st.cur = null; return; }
      if (st.cur.i < r.events.length) {
        const ev = r.events[st.cur.i++];
        onApply(ev);
        st.timer = setTimeout(() => { st.timer = null; arm(tid); }, wait(ev));
        return;
      }
      if (!r.done && !(st.latest && st.latest.id !== st.cur.id)) return;
      if (st.latest && st.latest.id !== st.cur.id) {
        st.cur = { id: st.latest.id, i: 0 };
        for (const k of [...st.rounds.keys()]) if (k !== st.latest.id) st.rounds.delete(k);
        arm(tid);
      } else {
        st.cur = null;
        for (const k of [...st.rounds.keys()]) if (k !== r.id) st.rounds.delete(k);
      }
    }
    function record(ev) {
      if (!['round_start', 'card', 'hole_reveal', 'decision', 'settle'].includes(ev.type)) return;
      const tid = ev.tableId; if (!tid) return;
      const st = tables.get(tid) ?? { rounds: new Map(), latest: null, cur: null, timer: null };
      tables.set(tid, st);
      const rid = ev.data?.roundId;
      if (ev.type === 'round_start') {
        const r = { id: rid, events: [ev], done: false };
        st.rounds.set(rid, r); st.latest = r;
      } else if (rid) {
        const r = st.rounds.get(rid) ?? { id: rid, events: [], done: ev.type === 'settle' };
        r.events.push(ev);
        if (ev.type === 'settle') r.done = true;
        st.rounds.set(rid, r);
      }
      arm(tid);
    }
    function reset() { for (const st of tables.values()) clearTimeout(st.timer); tables.clear(); }
    return { record, reset };
  }

/* ---------------- Beat 2: the live blackjack table ---------------- */
function cardEl(card, faceUp) {
  const el = document.createElement('div'); el.className = 'pc';
  el.innerHTML = '<div class="in"><div class="f"></div><div class="b"></div></div>';
  setFace(el, card); if (card && faceUp) el.classList.add('up');
  return el;
}
function setFace(el, card) {
  if (!card) return; const f = el.querySelector('.f');
  f.className = 'f' + (card.suit === 'h' || card.suit === 'd' ? ' red' : '');
  f.innerHTML = `<span class="r">${card.rank}</span><span class="s">${SUIT[card.suit] || ''}</span>`;
}
export function handTotal(cards) {
  let sum = 0, aces = 0;
  for (const c of cards) { if (!c) continue; if (c.rank === 'A') { aces++; sum += 11; } else sum += ['J', 'Q', 'K'].includes(c.rank) ? 10 : +c.rank; }
  while (sum > 21 && aces) { sum -= 10; aces--; }
  return cards.some(Boolean) ? sum : '';
}

function beat2Table(bus) {
  const root = bus.el('b2table'), wrap = root?.parentElement; if (!root) return {};
  const seatsEl = bus.el('b2seats'), dealerEl = bus.el('b2dealer'), dTotal = bus.el('b2dtotal'), shoe = bus.el('b2shoe');
  let tableId = null; const seats = []; let dealer = [];
  // seat 0 = dealer's left = viewer's right, around a D-shaped arc
  for (let i = 0; i < 7; i++) {
    const th = (20 + i * (140 / 6)) * Math.PI / 180, x = 580 + 470 * Math.cos(th), y = 64 + 380 * Math.sin(th);
    const el = document.createElement('div'); el.className = 'b2-seat empty'; el.style.left = x + 'px'; el.style.top = y + 'px';
    el.innerHTML = '<div class="b2-cards"></div><div class="b2-name"><span class="n">open seat</span> <b class="b2-total"></b></div><span class="b2-out"></span>';
    seatsEl.appendChild(el); seats.push({ el, player: null, hands: [] });
  }
  const fit = () => wrap.style.setProperty('--fit', Math.min(1, innerWidth / 1220, (innerHeight - 180) / 610).toFixed(3));
  addEventListener('resize', fit); fit();

  function setPlayer(i, p) {
    const s = seats[i]; if (!s) return; s.player = p;
    s.el.classList.toggle('empty', !p); s.el.classList.toggle('marco', !!p && isMarco(p.playerId, p.name));
    s.el.querySelector('.n').textContent = p ? p.name : 'open seat';
  }
  function clearCards() {
    dealer = []; dealerEl.innerHTML = '<div class="b2-hand"></div>'; dTotal.textContent = '';
    for (const s of seats) { s.hands = []; s.el.querySelector('.b2-cards').innerHTML = ''; s.el.querySelector('.b2-total').textContent = ''; s.el.querySelector('.b2-out').textContent = ''; }
  }
  function handEl(container, list, idx) {
    while (container.children.length <= idx) { const h = document.createElement('div'); h.className = 'b2-hand'; container.appendChild(h); }
    while (list.length <= idx) list.push([]);
    return container.children[idx];
  }
  function place(hand, cards, card, faceUp, animate) {
    const n = cards.length; cards.push(card);
    const el = cardEl(card, false); el.style.left = n * 28 + 'px'; hand.style.width = 58 + n * 28 + 'px'; hand.appendChild(el);
    if (animate && document.visibilityState === 'visible') {
      const scale = root.getBoundingClientRect().width / 1160 || 1, a = shoe.getBoundingClientRect(), b = el.getBoundingClientRect();
      el.style.transition = 'none'; el.style.transform = `translate(${(a.left - b.left) / scale}px, ${(a.top - b.top) / scale}px) rotate(-24deg)`;
      el.getBoundingClientRect(); el.style.transition = ''; el.style.transform = '';
      if (card && faceUp) setTimeout(() => el.classList.add('up'), 520);
    } else if (card && faceUp) el.classList.add('up');
    return el;
  }
  function addCard(to, seat, handIndex, card, faceUp, animate) {
    if (to === 'dealer') {
      place(handEl(dealerEl, [dealer], 0), dealer, card, faceUp, animate); dTotal.textContent = handTotal(dealer);
      return;
    }
    const s = seats[seat]; if (!s) return;
    const box = s.el.querySelector('.b2-cards'), hand = handEl(box, s.hands, handIndex || 0);
    place(hand, s.hands[handIndex || 0], card, faceUp, animate);
    s.el.querySelector('.b2-total').textContent = s.hands.map(handTotal).filter((x) => x !== '').join(' / ');
  }

  const show = storyDealShow({
    cardMs: 1000, holeMs: 1000, gapMs: 2000,
    onApply(ev) {
      const d = ev.data || {};
      if (ev.type === 'round_start') clearCards();
      else if (ev.type === 'card') addCard(d.to, d.seat, d.handIndex, d.card, d.faceUp !== false && !!d.card, true);
      else if (ev.type === 'hole_reveal') {
        const i = dealer.indexOf(null); if (i < 0) return;
        dealer[i] = d.card; const el = dealerEl.querySelectorAll('.pc')[i];
        if (el) { setFace(el, d.card); el.classList.add('up'); } dTotal.textContent = handTotal(dealer);
      } else if (ev.type === 'settle') settle(ev);
    },
  });

  function load(snap) {
    if (!snap?.tables) return;
    show.reset();
    const mp = snap.players?.find((p) => isMarco(p.playerId, p.name));
    tableId = mp?.tableId || tableId || 't1';
    const t = snap.tables.find((x) => x.id === tableId) || snap.tables[0]; if (!t) return;
    tableId = t.id; bus.el('b2tname').textContent = t.name || t.id; bus.tableId = tableId;
    clearCards();
    for (let i = 0; i < 7; i++) setPlayer(i, t.seats?.[i] || null);
    (t.dealer?.cards || []).forEach((c) => addCard('dealer', null, 0, c, !!c, false));
    (t.seats || []).forEach((s, i) => s?.hands?.forEach((h, hi) => h.cards.forEach((c) => addCard(i, i, hi, c, true, false))));
  }
  const refresh = () => fetch('/api/state').then((r) => r.json()).then(load).catch(() => {});
  if (bus.snap()) load(bus.snap()); else refresh();
  bus.on('hello', (ev) => load(ev.data)); bus.on('snapshot', (ev) => load(ev.data));

  const mine = (ev) => ev.tableId === tableId;
  bus.on('player_join', (ev) => {
    const d = ev.data;
    if (isMarco(d.playerId, d.name) && ev.tableId && ev.tableId !== tableId) { tableId = ev.tableId; refresh(); return; }
    if (mine(ev)) setPlayer(d.seat, { playerId: d.playerId, name: d.name });
  });
  bus.on('player_leave', (ev) => { if (mine(ev) && seats[ev.data.seat]?.player?.playerId === ev.data.playerId) setPlayer(ev.data.seat, null); });
  bus.on('round_start', (ev) => { if (mine(ev)) show.record(ev); });
  bus.on('bet', (ev) => { if (mine(ev)) { const o = seats[ev.data.seat]?.el.querySelector('.b2-out'); if (o) { o.className = 'b2-out'; o.textContent = `bets €${ev.data.amount}`; } } });
  bus.on('card', (ev) => { if (mine(ev)) show.record(ev); });
  bus.on('hole_reveal', (ev) => { if (mine(ev)) show.record(ev); });
  bus.on('settle', (ev) => { if (mine(ev)) show.record(ev); });
  function settle(ev) {
    const by = {};
    for (const r of ev.data.results || []) { (by[r.seat] ||= { net: 0, outs: [] }); by[r.seat].net += r.net; by[r.seat].outs.push(r.outcome); }
    for (const [seat, r] of Object.entries(by)) {
      const o = seats[seat]?.el.querySelector('.b2-out'); if (!o) continue;
      const cls = r.net > 0 ? 'win' : r.net < 0 ? 'lose' : 'push';
      o.className = 'b2-out ' + cls;
      o.textContent = r.outs.includes('blackjack') ? `Blackjack! +€${r.net}` : r.net > 0 ? `wins +€${r.net}` : r.net < 0 ? `loses €${-r.net}` : 'push';
    }
  }
  return {};
}

/* ---------------- Beat 2b: Marco's bet vs deck heat ---------------- */
// Our own running Hi-Lo count per table (from `card`/`hole_reveal`, reset on `shuffle`), turned into a true count at bet time.
// Counting starts when the page opens, so the first rounds of a shoe may under-read; it is a picture, not the detector.
function beat2Chart(bus) {
  const svg = bus.el('b2svg'); if (!svg) return;
  const rc = {}, rem = {}, rounds = new Map(), minBet = {};
  const count = (tid, c) => { if (c) rc[tid] = (rc[tid] || 0) + HILO(c.rank); };
  bus.on('shuffle', (ev) => { rc[ev.tableId] = 0; rem[ev.tableId] = 312; });
  bus.on('card', (ev) => { count(ev.tableId, ev.data.card); if (ev.data.shoe) rem[ev.tableId] = ev.data.shoe.remaining; });
  bus.on('hole_reveal', (ev) => count(ev.tableId, ev.data.card));
  bus.on('bet', (ev) => {
    const d = ev.data, tid = ev.tableId; if (tid !== bus.tableId) return;
    let r = rounds.get(d.roundId);
    if (!r) { r = { tc: (rc[tid] || 0) / Math.max(0.5, (rem[tid] || 312) / 52), marco: null, others: [] }; rounds.set(d.roundId, r); }
    // bets as "× this player's usual (smallest) bet", so a flat bettor sits at 1× whatever his stake
    const base = (minBet[d.playerId] = Math.min(minBet[d.playerId] || Infinity, d.amount)), x = d.amount / base;
    if (isMarco(d.playerId)) r.marco = x; else r.others.push(x);
    if (rounds.size > 60) rounds.delete(rounds.keys().next().value);
    draw();
  });
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; svg.appendChild(e); return e; };
  function draw() {
    // presentation: example rounds (Marco spikes when the deck is hot), scrolling so it always moves
    const EX = [[0,1,1.1],[0.5,1,1.2],[3,3.5,1.1],[3.6,4,1.3],[1,1,1.2],[-1,1,1],[0,1,1.1],[2.8,3,1.2],[4,4,1.1],[3.2,3.5,1.3],[0.4,1,1.2],[-0.5,1,1],[1.2,1.5,1.1],[3.8,4,1.2],[2.5,3,1.1],[0,1,1.2]];
    const data = Array.from({ length: 16 }, (_, i) => { const e = EX[(i + exOff) % EX.length]; return { tc: e[0], marco: e[1], others: [e[2]] }; });
    svg.innerHTML = '';
    const X0 = 70, X1 = 630, Y0 = 20, Y1 = 290, N = Math.max(10, data.length), cw = (X1 - X0) / N;
    if (!data.length) { mk('text', { x: 320, y: 160, 'text-anchor': 'middle' }, 'Waiting for marco_92 to place a bet…'); return; }
    const all = data.flatMap((r) => [r.marco, ...r.others]); const max = Math.max(4, Math.ceil(Math.max(...all)));
    const y = (v) => Y1 - (v / max) * (Y1 - Y0);
    data.forEach((r, i) => {
      const x = X0 + i * cw, heat = clamp(r.tc / 4, 0, 1);
      if (heat > 0) mk('rect', { x: x + 1, y: Y0, width: cw - 2, height: Y1 - Y0, rx: 8, fill: `rgba(63,107,85,${(0.08 + 0.35 * heat).toFixed(2)})` });
      mk('rect', { x: x + cw * 0.22, y: y(r.marco), width: cw * 0.56, height: Math.max(3, Y1 - y(r.marco)), rx: 6, fill: '#3F6B55' });
    });
    const pts = data.map((r, i) => { const v = r.others.length ? r.others.reduce((a, b) => a + b, 0) / r.others.length : 0; return `${X0 + (i + 0.5) * cw},${y(v)}`; });
    mk('polyline', { points: pts.join(' '), fill: 'none', stroke: '#6B655C', 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': '2 9' });
    mk('line', { x1: X0, x2: X1, y1: Y1, y2: Y1, stroke: '#CFC6B8', 'stroke-width': 2 });
    mk('text', { x: X0 - 12, y: Y0 + 14, 'text-anchor': 'end' }, `${max}×`);
    mk('text', { x: X0 - 12, y: Y1, 'text-anchor': 'end' }, '0');
    mk('text', { x: X1, y: Y1 + 34, 'text-anchor': 'end' }, 'bet vs his usual bet · one column per round →');
  }
  let exOff = 0;
  setInterval(() => { exOff++; draw(); }, 1600);
  draw();
}

/* ---------------- Beat 2c: signals + suspicion meter ---------------- */
const PLAIN = {
  bet_count: ['↗', 'He bets big only when the cards left in the deck favour him.'],
  accuracy: ['✓', 'He never makes a mistake. Every move is straight from the textbook.'],
  timing: ['⏱', 'He decides at exactly the same speed every time, like a metronome.'],
  deposit: ['€', 'Brand-new account, big first deposit within a minute.'],
  payout_bank: ['⇄', 'He wants his winnings sent to a different bank than he paid from.'],
};
const DEFAULT_IDS = ['bet_count', 'accuracy', 'timing'];
function beat2Signals(bus) {
  const list = bus.el('b2list'), fill = bus.el('b2fill'), scoreEl = bus.el('b2score'), levelEl = bus.el('b2level'); if (!list) return;
  let susp = null, ids = [], shown = -1;
  function setData(d) {
    if (!d || !isMarco(d.playerId, d.name)) return; susp = d;
    const live = (d.reasons || []).filter((r) => PLAIN[r.id]).sort((a, b) => b.strength - a.strength).map((r) => r.id);
    const next = live.length ? live : DEFAULT_IDS;
    if (next.join() !== ids.join()) { ids = next; list.innerHTML = ids.map((id) => `<div class="sig"><span class="ico">${PLAIN[id][0]}</span><p>${PLAIN[id][1]}</p></div>`).join(''); shown = -1; }
    reveal(bus._b2p || 0);
  }
  function reveal(p) {
    if (!ids.length) setData({ playerId: 'p_' + MARCO, reasons: [], score: 0, level: 'calm' });
    const n = ids.length, k = p < 0.5 ? 0 : Math.ceil(n * clamp((p - 0.5) / 0.48, 0, 1));
    if (k !== shown) { shown = k; [...list.children].forEach((el, i) => el.classList.toggle('on', i < k)); }
    const score = Math.round((susp?.score || 0) * (n ? k / n : 0));
    fill.style.width = clamp(score, 2, 100) + '%';
    const col = score >= 85 ? 'var(--catch)' : score >= 40 ? 'var(--warn)' : 'var(--good)';
    fill.style.backgroundColor = col; fill.style.color = col; scoreEl.textContent = score;
    levelEl.textContent = score >= 85 ? 'hold' : score >= 70 ? 'review' : score >= 40 ? 'watch' : 'calm'; levelEl.style.color = col;
  }
  bus._b2sig = reveal;
  bus.on('suspicion', (ev) => setData(ev.data));
  bus.on('hello', (ev) => { const m = Object.values(ev.data?.suspicion || {}).find((d) => isMarco(d.playerId, d.name)); if (m) setData(m); });
  fetch('/api/suspicion').then((r) => r.json()).then((j) => setData(Object.values(j.players || {}).find((d) => isMarco(d.playerId, d.name)))).catch(() => {});
  reveal(0);
}
