'use strict';
/* House Edge — live casino floor. Vanilla JS; state from /api/state + SSE, DOM updates batched in rAF. */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n) => (n < 0 ? '−€' : '€') + Math.abs(Math.round(n || 0)).toLocaleString('en-US');
const LV = { calm: 0, watch: 1, review: 2, hold: 3 };
const GLYPH = { s: '♠︎', h: '♥︎', d: '♦︎', c: '♣︎' };
const W = 440, H = 338, CX = 220, CY = 56, RX = 200, RY = 205, SHOE = { x: 367, y: 44 };

const S = { tbl: {}, order: [], players: {}, bal: {}, totals: {}, speed: 1, t: 0, susp: {}, alerts: [], holds: [], cnt: {}, bets: {}, view: 'floor', focus: null };
const inst = {}; // tableId -> [table instances]
const dirty = { tables: new Set(), panel: true, kpi: true, focus: true };
let raf = 0;
function kick() { if (!raf) raf = requestAnimationFrame(flush); }

/* ---------- state ---------- */
const lvl = (pid) => S.susp[pid]?.level || 'calm';
function loadSnapshot(sn) {
  S.speed = sn.speed ?? S.speed; S.t = sn.t ?? 0; S.totals = sn.totals || {};
  S.tbl = {}; S.order = [];
  for (const t of sn.tables || []) {
    t.seats = Array.from({ length: 7 }, (_, i) => (t.seats || []).find((s) => s && s.seat === i) || null);
    t.dealer = t.dealer || { cards: [] }; S.tbl[t.id] = t; S.order.push(t.id);
    if (!S.cnt[t.id]) S.cnt[t.id] = { rc: 0 };
    S.cnt[t.id].rem = t.shoe?.remaining;
  }
  S.players = {}; S.bal = {};
  for (const p of sn.players || []) { S.players[p.playerId] = p; S.bal[p.playerId] = p.balance; }
  for (const t of Object.values(S.tbl)) for (const s of t.seats) if (s) { S.bal[s.playerId] = s.balance; S.players[s.playerId] ??= { playerId: s.playerId, name: s.name, avatar: s.avatar, tableId: t.id }; }
  if (sn.suspicion) S.susp = sn.suspicion.players || sn.suspicion;
  ensureTables(); markAll();
}
function markAll() { S.order.forEach((id) => dirty.tables.add(id)); dirty.panel = dirty.kpi = dirty.focus = true; kick(); }
const hiLo = (r) => (['2', '3', '4', '5', '6'].includes(r) ? 1 : ['10', 'J', 'Q', 'K', 'A'].includes(r) ? -1 : 0);
function tcOf(tid) {
  const c = S.cnt[tid]; if (!c) return 0;
  const rem = c.rem ?? S.tbl[tid]?.shoe?.remaining ?? 312;
  return c.rc / Math.max(rem / 52, 0.5);
}
function count(tid, card) { if (card) (S.cnt[tid] ??= { rc: 0 }).rc += hiLo(card.rank); }
const findSeat = (t, pid) => t.seats.find((s) => s && s.playerId === pid);

function apply(e) {
  const d = e.data || {}, tid = e.tableId, t = S.tbl[tid];
  if (e.t != null) S.t = e.t;
  switch (e.type) {
    case 'hello': case 'snapshot': loadSnapshot(d); loadSusp(); return;
    case 'reset': S.alerts = []; S.holds = []; S.susp = {}; S.bets = {}; S.cnt = {}; return;
    case 'speed': S.speed = d.speed; paintSpeed(); return;
    case 'shuffle': S.cnt[tid] = { rc: 0, rem: 312 }; break;
    case 'round_start': if (!t) return; t.phase = 'betting'; t.roundId = d.roundId; t.turn = null; t.dealer = { cards: [] };
      t.seats.forEach((s) => { if (s) s.hands = []; }); break;
    case 'bet': { if (!t) return; const s = t.seats[d.seat]; if (!s) return; s.hands = [{ cards: [], bet: d.amount }]; S.bal[d.playerId] = d.balance; s.balance = d.balance;
      (S.bets[d.playerId] ??= []).push({ amt: d.amount, tc: tcOf(tid) }); if (S.bets[d.playerId].length > 36) S.bets[d.playerId].shift(); break; }
    case 'card': {
      if (!t) return; t.phase = 'dealing';
      if (d.shoe) { (S.cnt[tid] ??= { rc: 0 }).rem = d.shoe.remaining; }
      const c = d.faceUp === false ? null : d.card; count(tid, c);
      if (d.to === 'dealer') t.dealer.cards.push(c);
      else { const s = t.seats[d.seat]; if (!s) break; s.hands ??= []; const h = (s.hands[d.handIndex] ??= { cards: [], bet: s.hands[0]?.bet || 0 }); h.cards.push(c); h.total = d.total; h.soft = d.soft; }
      break; }
    case 'hole_reveal': if (!t) return; { const i = t.dealer.cards.indexOf(null); if (i >= 0) t.dealer.cards[i] = d.card; else t.dealer.cards.push(d.card); count(tid, d.card); } break;
    case 'turn': if (!t) return; t.phase = 'players'; t.turn = { seat: d.seat, handIndex: d.handIndex }; break;
    case 'dealer_done': if (!t) return; t.phase = 'dealer'; t.turn = null; break;
    case 'settle': if (!t) return; t.phase = 'settle'; t.turn = null;
      for (const r of d.results || []) { const s = t.seats[r.seat]; S.bal[r.playerId] = r.balance; if (!s) continue; s.balance = r.balance; (s.floats ??= []).push({ net: r.net, outcome: r.outcome }); }
      t.seats.forEach((s) => s && s.hands && s.hands.forEach((h) => (h.bet = 0))); break;
    case 'player_join': if (!t) return; t.seats[d.seat] = { seat: d.seat, playerId: d.playerId, name: d.name, avatar: d.avatar, balance: d.balance, hands: [] };
      S.bal[d.playerId] = d.balance; S.players[d.playerId] = { playerId: d.playerId, name: d.name, avatar: d.avatar, tableId: tid }; break;
    case 'player_leave': if (!t) return; if (t.seats[d.seat]?.playerId === d.playerId) t.seats[d.seat] = null; delete S.bal[d.playerId]; break;
    case 'suspicion': S.susp[d.playerId] = d; dirty.panel = dirty.kpi = dirty.focus = true; if (tid || d.tableId) dirty.tables.add(tid || d.tableId); kick(); return;
    case 'alert': S.alerts.unshift({ ...d, t: e.t, wall: new Date().toTimeString().slice(0, 5) }); S.alerts.length = Math.min(S.alerts.length, 30); dirty.panel = true; kick(); return;
    case 'payment': cage(d); return;
    case 'hold': S.holds.unshift({ ...d, t: e.t }); dirty.panel = dirty.kpi = true; kick(); return;
    default: return;
  }
  if (tid) dirty.tables.add(tid);
  dirty.kpi = dirty.focus = true; kick();
}

/* ---------- table instances ---------- */
function seatPos(k, fx, fy, ox = 0, oy = 0) {
  const a = ((15 + 25 * k) * Math.PI) / 180;
  return { x: CX + (RX * fx + ox) * Math.cos(a), y: CY + (RY * fy + oy) * Math.sin(a) };
}
function cardHTML(c) {
  if (!c) return '<div class="card back"></div>';
  return `<div class="card ${c.suit === 'h' || c.suit === 'd' ? 'red' : ''}"><span>${c.rank}</span><b>${GLYPH[c.suit] || ''}</b></div>`;
}
const key = (c) => (c ? c.rank + c.suit : 'x');
/* append new cards animated from the shoe; reveal hole cards with a flip; otherwise rebuild quietly */
function syncCards(host, cards, ax, ay, off) {
  const old = host._keys || [], nk = cards.map(key), n = cards.length;
  const mk = (c) => { const w = document.createElement('div'); w.innerHTML = cardHTML(c); return w.firstChild; };
  let mode = 'rebuild';
  if (n >= old.length && old.every((k, i) => k === nk[i])) mode = 'append';
  else if (n === old.length && old.every((k, i) => k === nk[i] || k === 'x')) mode = 'flip';
  const els = [...host.querySelectorAll('.card')];
  if (mode === 'rebuild') { els.forEach((e) => e.remove()); els.length = 0; }
  const layout = (el, i) => { const m = i - (n - 1) / 2; el.style.setProperty('--x', m * off + 'px'); el.style.setProperty('--y', -Math.abs(m) * 0.8 + 'px'); el.style.setProperty('--r', m * 4 + 'deg'); return m; };
  cards.forEach((c, i) => {
    let el = els[i];
    if (mode === 'rebuild' || !el || (mode === 'flip' && old[i] !== nk[i])) {
      const fresh = mk(c); if (el) el.replaceWith(fresh); else host.appendChild(fresh);
      el = fresh;
      const m = layout(el, i);
      el.style.setProperty('--dx', SHOE.x - (ax + m * off) + 'px'); el.style.setProperty('--dy', SHOE.y - ay + 'px');
      if (mode === 'append' || (mode === 'rebuild' && n - old.length === 1 && old.length > 0)) el.classList.add('in');
      else if (mode === 'flip') el.classList.add('flip');
    } else layout(el, i);
  });
  host._keys = nk;
}
function makeTable(tid, big) {
  const el = document.createElement('div'); el.className = 'tbl' + (big ? ' big' : '');
  let h = `<div class="ttl"></div><div class="felt"><i>HOUSE EDGE · BLACKJACK</i></div><div class="dealer-tag">Dealer</div><div class="shoe"></div>
    <div class="heat"><b></b><u></u></div><div class="heatlbl"></div><div class="dealer hand"><div class="cards"></div><div class="tot"></div></div>`;
  for (let k = 0; k < 7; k++) h += `<div class="seat empty" data-k="${k}"><div class="av"></div><div class="nm"></div></div><div class="chips" data-k="${k}"></div><div class="hand" data-k="${k}"><div class="tot"></div></div>`;
  el.innerHTML = h;
  const q = (s) => el.querySelector(s);
  const seats = [...Array(7)].map((_, k) => {
    const s = el.querySelector(`.seat[data-k="${k}"]`), p = seatPos(k, 0, 0, 0, 0);
    const sp = seatPos(k, 1, 1, 20, 24), cp = seatPos(k, 0.8, 0.8), hp = seatPos(k, 0.58, 0.58);
    s.style.left = sp.x - 15 + 'px'; s.style.top = sp.y - 15 + 'px';
    const chips = el.querySelector(`.chips[data-k="${k}"]`); chips.style.left = cp.x + 'px'; chips.style.top = cp.y + 'px';
    const hand = el.querySelector(`.hand[data-k="${k}"]`); hand.style.left = hp.x + 'px'; hand.style.top = hp.y + 'px';
    return { s, av: s.querySelector('.av'), nm: s.querySelector('.nm'), chips, hand, sp, cp, hp, sig: '', bet: 0 };
  });
  const dealer = q('.dealer'); const dtot = dealer.querySelector('.tot');
  const o = { el, tid, big, focusPid: null,
    update() {
      const t = S.tbl[tid]; if (!t) return;
      q('.ttl').innerHTML = `${esc(t.name)}<small>${esc(t.phase || '')}</small>`;
      syncCards(dealer, t.dealer.cards || [], CX, 92, 20);
      const tc = tcOf(tid), hv = Math.max(0, Math.min(1, (tc + 3) / 9));
      const b = q('.heat b'); b.style.height = Math.max(6, hv * 100) + '%'; b.style.backgroundColor = heatColor(hv);
      const lb = q('.heatlbl'), fav = tc >= 2;
      lb.className = 'heatlbl' + (fav ? ' fav' : ''); lb.innerHTML = `<em>${tc >= 0 ? '+' : ''}${tc.toFixed(1)}</em>${fav ? 'Deck favours the player' : 'True count'}`;
      t.seats.forEach((s, k) => {
        const v = seats[k];
        if (!s) { v.s.className = 'seat empty'; v.av.className = 'av'; v.av.textContent = ''; v.av.style.background = ''; v.av.onclick = null; v.nm.textContent = ''; v.sig = ''; syncCards(v.hand, [], 0, 0, 8); setChips(v, 0); return; }
        const L = lvl(s.playerId), me = o.focusPid === s.playerId;
        v.s.className = 'seat' + (t.turn && t.turn.seat === k ? ' turn' : '') + (o.focusPid && !me ? ' dim' : '') + (me ? ' me' : '');
        v.av.className = 'av' + (L !== 'calm' ? ' l-' + L : '');
        const sg = s.playerId; if (v.sig !== sg) {
          v.sig = sg; v.av.style.background = s.avatar || '#c9a96e'; v.av.style.color = lum(s.avatar) > 0.5 ? '#101010' : '#f3eee4';
          v.av.textContent = initials(s.name); v.nm.textContent = s.name; v.av.onclick = () => openFocus(s.playerId);
        }
        const cards = (s.hands || []).flatMap((h) => h.cards || []);
        syncCards(v.hand, cards, v.hp.x, v.hp.y, 12);
        const h0 = (s.hands || [])[0]; v.hand.querySelector('.tot').textContent = h0 && h0.total ? h0.total : '';
        setChips(v, (s.hands || []).reduce((a, h) => a + (h.bet || 0), 0));
        if (s.floats && s.floats.length) { s.floats.splice(0).forEach((f) => floatAt(v.s, f)); }
      });
    } };
  dealer.style.left = CX + 'px'; dealer.style.top = '92px'; dealer.classList.add('hand');
  function setChips(v, bet) {
    if (bet === v.bet) return; v.bet = bet;
    if (!bet) { v.chips.innerHTML = ''; return; }
    const n = Math.min(6, Math.max(1, Math.ceil(bet / 25)));
    let c = ''; for (let i = 0; i < n; i++) c += `<div class="chip" style="top:${-i * 2.6}px"></div>`;
    v.chips.innerHTML = `<div class="stack" style="--sx:${v.sp.x - v.cp.x}px;--sy:${v.sp.y - v.cp.y}px">${c}</div><div class="amt">${bet}</div>`;
  }
  return o;
}
function floatAt(seatEl, f) {
  const n = document.createElement('div'); const v = Math.round(f.net);
  n.className = 'fl ' + (v > 0 ? 'w' : v < 0 ? 'l' : 'p'); n.textContent = v > 0 ? '+€' + v : v < 0 ? '−€' + Math.abs(v) : 'push';
  seatEl.appendChild(n); setTimeout(() => n.remove(), 2300);
}
const initials = (n) => String(n || '?').replace(/[^a-z]/gi, '').slice(0, 2).toUpperCase() || '?';
function lum(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0.5; const v = parseInt(m[1], 16); return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255; }
function heatColor(h) {
  const A = [85, 96, 108], B = [201, 169, 110], C = [212, 85, 63]; const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
  const c = h < 0.56 ? mix(A, B, h / 0.56) : mix(B, C, (h - 0.56) / 0.44); return `rgb(${c})`;
}

/* ---------- floor ---------- */
function ensureTables() {
  const room = $('room');
  if (room.children.length === S.order.length && S.order.every((id, i) => room.children[i].dataset.tid === id)) return;
  room.innerHTML = ''; for (const k in inst) delete inst[k];
  for (const id of S.order) {
    const cell = document.createElement('div'); cell.className = 'tcell'; cell.dataset.tid = id;
    const sc = document.createElement('div'); sc.className = 'tscale'; const o = makeTable(id, false);
    sc.appendChild(o.el); cell.appendChild(sc); room.appendChild(cell); (inst[id] ??= []).push(o);
  }
  fit();
}
function fit() {
  const room = $('room'); if (!room.children.length) return;
  const cols = room.children.length <= 4 ? 2 : 3; room.style.gridTemplateColumns = `repeat(${cols},1fr)`;
  const cw = room.clientWidth / cols - 10, ch = room.clientHeight / 2 - 6, s = Math.min(cw / W, ch / H);
  for (const cell of room.children) { cell.style.width = W * s + 'px'; cell.style.height = H * s + 'px'; cell.firstChild.style.transform = `scale(${s})`; }
  if (S.focus) fitFocus();
}
addEventListener('resize', fit);

/* ---------- focus drawer ---------- */
let fInst = null, fTid = null;
function openFocus(pid) {
  const p = S.players[pid]; if (!p) return;
  const t = Object.values(S.tbl).find((x) => x.seats.some((s) => s && s.playerId === pid)); if (!t) return;
  closeFocus(true); S.focus = pid; fTid = t.id;
  const f = $('focus'); f.innerHTML = `<div class="f-left" id="fLeft"><div class="tscale" id="fScale"></div></div><div class="f-right" id="fRight"></div>`;
  fInst = makeTable(t.id, true); fInst.focusPid = pid; (inst[t.id] ??= []).push(fInst); $('fScale').appendChild(fInst.el);
  f.classList.add('open'); f.setAttribute('aria-hidden', 'false'); fitFocus(); fInst.update(); dirty.focus = true; kick();
}
function closeFocus(quiet) {
  if (fInst) { inst[fTid] = (inst[fTid] || []).filter((x) => x !== fInst); fInst = null; }
  S.focus = null; const f = $('focus'); f.classList.remove('open'); f.setAttribute('aria-hidden', 'true'); if (!quiet) setTimeout(() => { if (!S.focus) f.innerHTML = ''; }, 800);
}
function fitFocus() {
  const l = $('fLeft'), sc = $('fScale'); if (!l || !sc) return;
  const s = Math.min(l.clientWidth / W, l.clientHeight / H, 1.9); sc.style.transform = `scale(${s})`;
  sc.style.left = (l.clientWidth - W * s) / 2 + 'px'; sc.style.top = Math.max(0, (l.clientHeight - H * s) / 2 - 20) + 'px';
}
function paintFocus() {
  const pid = S.focus, r = $('fRight'); if (!pid || !r) return;
  const p = S.players[pid] || {}, su = S.susp[pid], L = lvl(pid), score = su ? su.score : 0;
  const on = S.tbl[fTid]?.seats.some((s) => s && s.playerId === pid);
  const col = L === 'hold' ? '#c2453d' : L === 'calm' ? '#c9a96e' : '#d9a441', C = 2 * Math.PI * 40;
  const reasons = (su?.reasons || []).slice().sort((a, b) => b.strength - a.strength);
  const bets = S.bets[pid] || [], mx = Math.max(25, ...bets.map((b) => b.amt));
  const sig = JSON.stringify([score, L, reasons.map((x) => x.strength.toFixed(2)), bets.length, on, su?.hands]);
  if (r._sig === sig) return; r._sig = sig;
  r.innerHTML = `<div class="f-head"><div><h2>${esc(p.name)}</h2><div class="eyebrow sub">${esc(S.tbl[fTid]?.name)} · ${on ? 'seated' : 'left the floor'} · ${su?.hands ?? p.handsPlayed ?? 0} hands</div></div><button class="close" id="fClose" aria-label="Close">×</button></div>
  <div class="dial"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="3"/>
    <circle class="arc" cx="50" cy="50" r="40" fill="none" stroke="${col}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - score / 100)}" transform="rotate(-90 50 50)"/>
    <text class="sc" x="50" y="58" text-anchor="middle">${Math.round(score)}</text></svg>
    <div><span class="pill ${L}">${L}</span><div class="f-note">Suspicion score out of 100. Watch from 40, review from 70, hold from 85.</div></div></div>
  <div><div class="eyebrow">Why</div><div style="margin-top:10px">${reasons.length ? reasons.map((x) => `<div class="reason"><div class="t">${esc(x.label)}</div><div class="d">${esc(x.detail)}</div><div class="bar"><i style="width:${Math.round(x.strength * 100)}%"></i></div></div>`).join('') : '<div class="f-note">Nothing unusual so far.</div>'}</div></div>
  <div><div class="eyebrow">Bet history · coloured by deck heat</div><div class="bets">${bets.map((b) => `<i title="€${b.amt}" style="height:${Math.max(6, (b.amt / mx) * 100)}%;background:${heatColor(Math.max(0, Math.min(1, (b.tc + 3) / 9)))}"></i>`).join('')}</div>
  <div class="f-note">Bars jump in gold and red when the deck is hot.</div></div>`;
  $('fClose').onclick = () => closeFocus();
}
const suspects = () => Object.values(S.susp).sort((a, b) => b.score - a.score);

/* ---------- panels ---------- */
const fmtT = (ms) => { if (ms == null) return '—'; const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); const ss = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`; };
function spark(h) {
  const a = (h || []).slice(-40), n = Math.max(a.length, 2), y = (v) => 26 - (Math.min(100, v) / 100) * 24;
  const pts = a.map((v, i) => `${(i / (n - 1)) * 74},${y(v).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 74 28">${[40, 70, 85].map((v) => `<line class="th" x1="0" x2="74" y1="${y(v)}" y2="${y(v)}"/>`).join('')}<polyline points="${pts}"/></svg>`;
}
let lastPanel = '';
function paintPanel() {
  const top = suspects().slice(0, 5);
  const w = $('watch'), ws = JSON.stringify(top.map((s) => [s.playerId, Math.round(s.score), s.level, s.history?.length]));
  if (w._s !== ws) {
    w._s = ws;
    w.innerHTML = top.length ? top.map((s) => { const p = S.players[s.playerId] || {}, r = (s.reasons || []).slice().sort((a, b) => b.strength - a.strength)[0];
      return `<div class="wrow" data-p="${esc(s.playerId)}"><div class="av" style="background:${esc(p.avatar || '#c9a96e')};color:${lum(p.avatar) > 0.5 ? '#101010' : '#f3eee4'}">${initials(s.name)}</div>
      <div><div class="n">${esc(s.name)} <span class="pill ${s.level}">${s.level}</span></div><div class="r">${s.level === 'calm' ? 'Nothing unusual' : r ? esc(r.label) : 'No pattern yet'}</div></div>${spark(s.history)}</div>`; }).join('')
      : '<div class="empty-note">The floor is calm. No one is being watched.</div>';
    w.querySelectorAll('.wrow').forEach((n) => (n.onclick = () => openFocus(n.dataset.p)));
  }
  const al = $('alerts'), as = JSON.stringify(S.alerts.map((a) => [a.playerId, a.to, a.t]));
  if (al._s !== as) { al._s = as; al.innerHTML = S.alerts.length ? S.alerts.slice(0, 8).map((a) => `<div class="fe"><time>${a.wall || fmtT(a.t)}</time><p>${esc(a.headline)}</p></div>`).join('') : '<div class="empty-note">No alerts yet.</div>'; }
  const ho = $('holds'), hs = JSON.stringify(S.holds.map((h) => [h.playerId, h.amountEur, h.t]));
  if (ho._s !== hs) { ho._s = hs; ho.innerHTML = S.holds.length ? S.holds.slice(0, 5).map((h) => { const u = h.payment?.stripe?.dashboardUrl;
    return `<div class="fe"><time class="amtbig" style="font-size:17px">${eur(h.amountEur)}</time><p>${esc(h.name)}<em>${esc(h.reason)}</em>${u ? `<em><a href="${esc(u)}" target="_blank" rel="noopener">View in Stripe</a></em>` : ''}</p></div>`; }).join('') : '<div class="empty-note">Nothing held.</div>'; }
}
function paintKpi() {
  let seated = 0; for (const t of Object.values(S.tbl)) for (const s of t.seats) if (s) seated++;
  let risk = 0; for (const s of suspects()) if (LV[s.level] >= 2 && S.bal[s.playerId] != null) risk += S.bal[s.playerId];
  const held = S.holds.reduce((a, h) => a + (h.amountEur || 0), 0);
  $('kPlayers').textContent = seated; $('kGgr').textContent = eur(S.totals.ggr);
  const k = $('kRisk'); k.textContent = eur(risk); k.classList.toggle('warm', risk > 0);
  $('kHeld').innerHTML = `${S.holds.length} <small>· ${eur(held)}</small>`; $('kHeld').classList.toggle('warm', S.holds.length > 0);
}
function paintSpeed() { document.documentElement.style.setProperty('--anim', (S.speed >= 50 ? 80 : S.speed >= 10 ? 220 : 450) + 'ms'); document.querySelectorAll('#speed button').forEach((b) => b.classList.toggle('on', +b.dataset.s === S.speed)); }

function flush() {
  raf = 0;
  for (const id of dirty.tables) (inst[id] || []).forEach((o) => o.update());
  dirty.tables.clear();
  if (dirty.panel) { dirty.panel = false; paintPanel(); }
  if (dirty.kpi) { dirty.kpi = false; paintKpi(); paintSpeed(); }
  if (dirty.focus) { dirty.focus = false; if (S.focus) paintFocus(); }
}

/* ---------- controls ---------- */
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).catch(() => {});
function setSpeed(s) { S.speed = s; paintSpeed(); post('/api/speed', { speed: s }); }
function setView(v) {
  S.view = v; document.querySelectorAll('.nav').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  $('floor').hidden = v !== 'floor'; $('soon').hidden = v === 'floor'; if (v !== 'floor') closeFocus(); else fit();
}
document.querySelectorAll('.nav').forEach((b) => (b.onclick = () => setView(b.dataset.view)));
document.querySelectorAll('#speed button').forEach((b) => (b.onclick = () => setSpeed(+b.dataset.s)));
$('helpBtn').onclick = () => ($('legend').hidden = !$('legend').hidden);
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { closeFocus(); $('legend').hidden = true; }
  else if (k === 'f') { setView('floor'); closeFocus(); }
  else if (k === 't') { const s = suspects()[0]; if (s) { setView('floor'); openFocus(s.playerId); } }
  else if (k === '1') setSpeed(1); else if (k === '2') setSpeed(10); else if (k === '3') setSpeed(50);
  else if (k === 'r') { closeFocus(); post('/api/reset', { seed: 7 }); }
  else if (e.key === '?') $('legend').hidden = !$('legend').hidden;
});

/* ---------- data ---------- */
async function loadSusp() {
  try { const r = await fetch('/api/suspicion'); if (!r.ok) return; const j = await r.json();
    if (j.players) S.susp = { ...S.susp, ...j.players };
    if (Array.isArray(j.alerts) && !S.alerts.length) S.alerts = j.alerts.slice().reverse();
    if (Array.isArray(j.holds) && !S.holds.length) S.holds = j.holds.slice().reverse();
    markAll(); } catch {}
}
async function pollTotals() { try { const sn = await (await fetch('/api/state')).json(); S.totals = sn.totals || S.totals; S.speed = sn.speed ?? S.speed; dirty.kpi = true; kick(); } catch {} }
(async function boot() {
  try { loadSnapshot(await (await fetch('/api/state')).json()); } catch {}
  loadSusp(); fit();
  const es = new EventSource('/api/stream');
  es.onmessage = (m) => { try { apply(JSON.parse(m.data)); } catch {} };
  setInterval(pollTotals, 2500);
})();

// ---- The Cage: every real money movement (Stripe test PaymentIntents + OBP sandbox transactions) ----
const CAGE = [];
const BANKS = { houseedge01: 'House Edge Bank', lumenneo01: 'Lumen Neobank (LT)' };
function cage(p) {
  const real = p.stripe || p.obp;
  if (!real && CAGE.some((x) => x.stripe || x.obp)) return; // once real money flows, hide simulated crowd rows
  if (real) for (let i = CAGE.length - 1; i >= 0; i--) if (!CAGE[i].stripe && !CAGE[i].obp) CAGE.splice(i, 1);
  p._time = new Date().toTimeString().slice(0, 8);
  CAGE.unshift(p); CAGE.length = Math.min(CAGE.length, 12);
  const el = document.getElementById('cage'); if (!el) return;
  const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  el.innerHTML = CAGE.slice(0, 5).map((x) => {
    const pl = (S.players && S.players[x.playerId]) || {}; const name = pl.name || x.playerId.replace(/^p_/, '');
    const out = x.kind === 'cashout'; const tags = [];
    if (x.stripe) tags.push(`<a class="tag ${x.status === 'held' ? 'held' : 'ok'}" href="${esc(x.stripe.dashboardUrl)}" target="_blank" rel="noopener">Stripe · ${x.status === 'held' ? 'authorised, not captured' : esc(x.status)} ↗</a>`);
    else tags.push(`<span class="tag">${x.status === 'held' ? 'held' : 'ledger · simulated'}</span>`);
    if (x.obp) {
      const from = BANKS[x.obp.bankId] || x.obp.bankId, to = x.obp.counterpartyBankId ? (BANKS[x.obp.counterpartyBankId] || x.obp.counterpartyBankId) : null;
      const n = (x.obp.transactionIds || [x.obp.transactionId]).filter(Boolean).length;
      tags.push(`<span class="tag ${x.obp.backend === 'local' ? '' : 'ok'}">OBP ${x.obp.backend === 'local' ? 'local' : 'sandbox'} · ${out && to ? esc(from) + ' → ' + esc(to) : 'into ' + esc(from)}${n > 1 ? ' · ' + n + ' transfers' : ''}</span>`);
      if (out && x.obp.counterpartyBankId && x.obp.counterpartyBankId !== x.obp.bankId) tags.push('<span class="tag warn">different bank than the card</span>');
    }
    const time = new Date().toTimeString().slice(0, 8);
    return `<div class="crow"><span>${x._time || (x._time = time)}</span><span class="av" style="background:${esc(pl.avatar || '#8b8478')}">${esc(name.slice(0, 2).toUpperCase())}</span>
      <span class="nm">${esc(name)}</span><span>${out ? 'Cash-out · bank transfer' : 'Deposit · card'}</span>
      <span class="camt ${out ? 'out' : ''}">${out ? '−' : '+'}€${Number(x.amountEur).toLocaleString('en-US', { maximumFractionDigits: 2 })}</span><span class="tags">${tags.join('')}</span></div>`;
  }).join('');
}
