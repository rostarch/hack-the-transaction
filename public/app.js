'use strict';
/* House Edge — live casino floor. Vanilla JS; state from /api/state + SSE, DOM updates batched in rAF. */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n) => (n < 0 ? '−€' : '€') + Math.abs(Math.round(n || 0)).toLocaleString('en-US');
const LV = { calm: 0, watch: 1, review: 2, hold: 3 };
const GLYPH = { s: '♠︎', h: '♥︎', d: '♦︎', c: '♣︎' };

const S = { tbl: {}, order: [], players: {}, bal: {}, totals: {}, speed: 1, t: 0, susp: {}, alerts: [], holds: [], cnt: {}, bets: {} };
const dirty = { tables: new Set(), panel: true, kpi: true, focus: true, plan: true };
let close = false;
const lastSeat = {}; // playerId -> {tid,k}; survives player_leave so cash-out lines start at the right chair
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
  for (const t of Object.values(S.tbl)) for (const s of t.seats) if (s) { lastSeat[s.playerId] = { tid: t.id, k: s.seat }; S.bal[s.playerId] = s.balance; S.players[s.playerId] ??= { playerId: s.playerId, name: s.name, avatar: s.avatar, tableId: t.id }; }
  if (sn.suspicion) S.susp = sn.suspicion.players || sn.suspicion;
  ensureTables(); markAll();
}
function markAll() { S.order.forEach((id) => dirty.tables.add(id)); dirty.panel = dirty.kpi = dirty.focus = dirty.plan = true; kick(); }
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
    case 'reset': Ambient.reset(); Ambient.held(null); S.alerts = []; S.holds = []; S.susp = {}; S.bets = {}; S.cnt = {}; S.vis = {}; dealShow?.reset(); return;
    case 'speed': S.speed = d.speed; paintSpeed(); return;
    case 'shuffle': S.cnt[tid] = { rc: 0, rem: 312 }; break;
    case 'round_start': if (!t) return; t.phase = 'betting'; t.roundId = d.roundId; t.turn = null; t.dealer = { cards: [] };
      t.seats.forEach((s) => { if (s) s.hands = []; }); break;
    case 'bet': { if (!t) return; const s = t.seats[d.seat]; if (!s) return; s.hands = [{ cards: [], bet: d.amount }]; S.bal[d.playerId] = d.balance; s.balance = d.balance;
      (S.bets[d.playerId] ??= []).push({ amt: d.amount, tc: tcOf(tid) }); if (S.bets[d.playerId].length > 36) S.bets[d.playerId].shift(); break; }
    case 'card': {
      if (!t) return; t.phase = 'dealing';
      if (d.shoe) {
        (S.cnt[tid] ??= { rc: 0 }).rem = d.shoe.remaining;
        Object.assign(t.shoe ??= { decks: 6 }, d.shoe);
      }
      const c = d.faceUp === false ? null : d.card; count(tid, c);
      if (d.to === 'dealer') { t.dealer.cards.push(c); t.dealer.total = d.total; }
      else { const s = t.seats[d.seat]; if (!s) break; s.hands ??= []; const h = (s.hands[d.handIndex] ??= { cards: [], bet: s.hands[0]?.bet || 0 }); h.cards.push(c); h.total = d.total; h.soft = d.soft; }
      break; }
    case 'hole_reveal': if (!t) return; { const i = t.dealer.cards.indexOf(null); if (i >= 0) t.dealer.cards[i] = d.card; else t.dealer.cards.push(d.card); count(tid, d.card); } break;
    case 'decision': {
      if (!t || d.action !== 'split') return;
      const hands = t.seats[d.seat]?.hands;
      const hand = hands?.[d.handIndex];
      if (hand?.cards.length === 2) {
        hands.splice(d.handIndex + 1, 0, { cards: [hand.cards.pop()], bet: hand.bet });
      }
      break;
    }
    case 'turn': if (!t) return; t.phase = 'players'; t.turn = { seat: d.seat, handIndex: d.handIndex }; break;
    case 'dealer_done': if (!t) return; t.phase = 'dealer'; t.dealer.total = d.total; t.turn = null; break;
    case 'settle': if (!t) return; t.phase = 'settle'; t.turn = null;
      for (const r of d.results || []) { Ambient.pulse(tid, r.seat, lvl(r.playerId)); const s = t.seats[r.seat]; S.bal[r.playerId] = r.balance; if (!s) continue; s.balance = r.balance; (s.floats ??= []).push({ net: r.net, outcome: r.outcome }); }
      t.seats.forEach((s) => s && s.hands && s.hands.forEach((h) => (h.bet = 0))); break;
    case 'player_join': if (!t) return; lastSeat[d.playerId] = { tid, k: d.seat }; Ambient.join(tid, d.seat); t.seats[d.seat] = { seat: d.seat, playerId: d.playerId, name: d.name, avatar: d.avatar, balance: d.balance, hands: [] };
      S.bal[d.playerId] = d.balance; S.players[d.playerId] = { playerId: d.playerId, name: d.name, avatar: d.avatar, tableId: tid }; break;
    case 'player_leave': if (!t) return; Ambient.leave(tid, d.seat); if (t.seats[d.seat]?.playerId === d.playerId) t.seats[d.seat] = null; delete S.bal[d.playerId]; break;
    case 'suspicion': S.susp[d.playerId] = d; dirty.panel = dirty.kpi = dirty.focus = true; if (tid || d.tableId) dirty.tables.add(tid || d.tableId); kick(); return;
    case 'alert': S.alerts.unshift({ ...d, t: e.t, wall: new Date().toTimeString().slice(0, 5) }); S.alerts.length = Math.min(S.alerts.length, 30); dirty.panel = true; kick(); return;
    case 'payment': cage(d); moneyLine(d); return;
    case 'presenter': Story.remote(d); return;
    case 'hold': if (d.amountEur) Ambient.held('HELD ' + eur(d.amountEur)); S.holds.unshift({ ...d, t: e.t }); dirty.panel = dirty.kpi = true; kick(); return;
    default: return;
  }
  if (tid) dirty.tables.add(tid);
  dirty.kpi = dirty.focus = true; kick();
}

/* ---------- floor plan ---------- */
function ensureTables() {
  FloorPlan.build($('plan'), S.order.map((id) => ({ id, name: S.tbl[id]?.name })), {
    onSeat: (pid) => Story.jump('table', pid),
    onTable: (tid) => { const t = S.tbl[tid]; if (!t) return; const ps = t.seats.filter(Boolean).sort((a, b) => (S.susp[b.playerId]?.score || 0) - (S.susp[a.playerId]?.score || 0)); if (ps[0]) Story.jump('table', ps[0].playerId); },
  });
  dirty.plan = true; kick();
}
const FOCUS = () => Story.focus();
const suspects = () => Object.values(S.susp).sort((a, b) => b.score - a.score);

/* ---------- acts: floor · table · journey · scale — one page, presenter-driven, 300ms cross-fade ---------- */
const ACT = { act: 'floor', pid: null, view: null, el: null, seq: 0 };
const MOD = { table: './views/table.js', journey: './views/journey.js', scale: './views/scale.js' };
const topSuspect = () => suspects()[0]; // departed players included: their journey is the story
async function setAct(act, pid = null, remote = false) {
  if (!['floor', 'table', 'journey', 'scale'].includes(act)) return;
  if ((act === 'table' || act === 'journey') && !pid) return;
  if (act === 'scale' || act === 'floor') pid = null;
  if (act === ACT.act && pid === ACT.pid) return;
  const seq = ++ACT.seq, old = ACT.el, oldView = ACT.view;
  Object.assign(ACT, { act, pid, view: null, el: null }); document.body.dataset.act = act;
  if (old) { old.classList.remove('on'); setTimeout(() => { try { oldView && oldView.destroy(); } catch {} old.remove(); }, 320); }
  $('floorAct').classList.toggle('off', act !== 'floor');
  if (act === 'floor') { Ambient.pause(false); dirty.plan = true; kick(); return; }
  let mod; try { mod = await import(MOD[act]); } catch { if (seq === ACT.seq) { ACT.act = null; setAct('floor', null, remote); } return; } // scale.js may not exist yet
  if (seq !== ACT.seq) return;
  const el = document.createElement('div'); el.className = 'act-view'; $('stage').appendChild(el);
  const onClose = () => Story.go(0);
  try {
    ACT.view = act === 'table' ? mod.mountTable(el, { playerId: pid, getState: () => ({ tbl: paintedTbl(), susp: S.susp, cnt: S.cnt, bets: S.bets }), onClose })
      : act === 'journey' ? mod.mountJourney(el, { playerId: pid, onClose }) : mod.mountScale(el, { onClose });
  } catch (err) { console.error(err); el.remove(); return; }
  ACT.el = el; requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
  setTimeout(() => { if (ACT.seq === seq) Ambient.pause(true); }, 320);
}

/* ---------- presenter story: manual steps only (→/Space next, ← back). Nothing here runs on a timer. ----------
   Steps follow CONTRACT v2.3. We drive locally and broadcast with POST /api/presenter {act, playerId, step, index, sub};
   other screens follow via SSE `presenter`. The simulation keeps running underneath every step. */
const STEPS = [
  { step: 'floor_calm', act: 'floor' }, { step: 'marco_flagged', act: 'floor' }, { step: 'table', act: 'table' },
  { step: 'journey_deposit', act: 'journey' }, { step: 'journey_signals', act: 'journey' }, { step: 'journey_hold', act: 'journey' },
  { step: 'stripe_hold', act: 'journey' }, { step: 'obp_trail', act: 'journey' }, { step: 'scale', act: 'scale' }, { step: 'scale_fixed', act: 'scale' },
];
const Story = (() => {
  let i = 0, sub = 0, pid = null, quietUntil = 0;
  const jcache = {};
  const signals = (j) => (j?.steps || []).filter((s) => s.kind === 'signal');
  async function journey(p) {
    if (!p) return null; if (jcache[p]) return jcache[p];
    try { const r = await fetch(`/api/journey/${encodeURIComponent(p)}`); if (r.ok) return (jcache[p] = await r.json()); } catch {}
    return null;
  }
  const who = () => pid || topSuspect()?.playerId || 'p_marco_92';
  const nm = (p) => S.players[p]?.name || S.susp[p]?.name || String(p || '').replace(/^p_/, '');
  const handT = (h) => `hand ${h ?? 0}`;
  function li(cls, t, b, sp) { return `<li class="${cls}"><time>${esc(t)}</time><div><b>${esc(b)}</b>${sp ? `<span>${esc(sp)}</span>` : ''}</div></li>`; }
  async function paint() {
    const st = STEPS[i], el = $('story'), p = who();
    $('stepN').textContent = `${i + 1} / ${STEPS.length}`;
    document.body.dataset.step = st.step; markAll();
    if (st.step === 'floor_calm' || st.act === 'table' || st.act === 'scale') { el.classList.add('off'); return; }
    let html = '';
    if (st.step === 'marco_flagged') {
      const s = S.susp[p], r = (s?.reasons || []).slice().sort((a, b) => b.strength - a.strength)[0];
      html = `<span class="cap">Flagged · ${esc(tno(s?.tableId || S.players[p]?.tableId))} · risk ${Math.round(s?.score || 0)}</span><h3>${esc(nm(p))} <em>plays too well</em>.</h3>${r ? `<ol>${li('amber', 'why', r.label)}</ol>` : ''}`;
    } else {
      const j = await journey(p); if (STEPS[i] !== st) return;
      const steps = j?.steps || [], dep = steps.find((s) => s.kind === 'deposit'), hold = steps.find((s) => s.kind === 'hold'), sig = signals(j);
      const k = STEPS.findIndex((x) => x.step === st.step), atLeast = (name) => k >= STEPS.findIndex((x) => x.step === name);
      const rows = [];
      if (dep) rows.push(li('', handT(dep.hand), dep.title, dep.detail));
      if (atLeast('journey_signals')) sig.slice(0, st.step === 'journey_signals' ? sub + 1 : sig.length).forEach((g) => rows.push(li('amber', handT(g.hand), g.title, g.detail)));
      if (atLeast('journey_hold') && hold) rows.push(li('red', handT(hold.hand), hold.title, hold.detail));
      if (atLeast('stripe_hold') && hold?.stripe) rows.push(li('red', 'stripe', 'Authorised, not captured', hold.stripe.paymentIntentId));
      if (atLeast('obp_trail') && (hold?.obp || dep?.obp)) { const o = hold?.obp || dep.obp; rows.push(li('', 'OBP', `${o.bankId} → ${o.counterpartyBankId || '—'}`, o.transactionIds?.length ? `${o.transactionIds.length} sandbox transfer(s)` : 'transfer not sent')); }
      const head = { journey_deposit: 'It starts with <em>a deposit</em>.', journey_signals: `Signal ${Math.min(sub + 1, sig.length || 1)} of ${sig.length || 1}: <em>not a person</em>.`,
        journey_hold: 'The cash-out <em>is held</em>.', stripe_hold: 'Stripe: <em>authorised, not captured</em>.', obp_trail: 'The money trail <em>stops here</em>.' }[st.step];
      html = `<span class="cap">Journey · ${esc(nm(p))}</span><h3>${head}</h3><ol>${rows.join('')}</ol>`;
    }
    el.innerHTML = html; el.classList.remove('off');
  }
  async function apply(broadcast) {
    const st = STEPS[i], p = who();
    if (st.act !== 'table' && st.act !== 'journey') await setAct(st.act); else await setAct(st.act, p);
    if (st.step === 'scale_fixed') ACT.view?.applyFixes?.();
    if (broadcast) { quietUntil = Date.now() + 1500; post('/api/presenter', { act: st.act, playerId: st.act === 'floor' && st.step === 'floor_calm' ? null : p, step: st.step, index: i, sub }); }
    paint();
  }
  async function next() {
    if (STEPS[i].step === 'journey_signals') { const n = signals(await journey(who())).length; if (sub + 1 < n) { sub++; return apply(true); } }
    if (i < STEPS.length - 1) { i++; sub = 0; if (i === 1) pid = topSuspect()?.playerId || null; return apply(true); }
  }
  async function prev() {
    if (STEPS[i].step === 'journey_signals' && sub > 0) { sub--; return apply(true); }
    if (i > 0) { i--; if (STEPS[i].step === 'journey_signals') sub = Math.max(0, signals(await journey(who())).length - 1); return apply(true); }
  }
  function go(n, p) { i = Math.max(0, Math.min(STEPS.length - 1, n)); sub = 0; if (p) pid = p; else if (i === 0) pid = null; return apply(true); }
  /* follow another screen (or the v2.3 server). Echoes of our own POST are ignored briefly. */
  function remote(d) {
    if (!d || Date.now() < quietUntil) return;
    let n = d.step ? STEPS.findIndex((x) => x.step === d.step) : typeof d.index === 'number' ? d.index : -1;
    if (n < 0) { setAct(d.act, d.playerId || null, true); n = STEPS.findIndex((x) => x.act === d.act); if (n < 0) return; }
    i = n; sub = d.sub || 0; if (d.playerId) pid = d.playerId; apply(false);
  }
  /* direct jumps (F/T/J/S, clicks on seats) keep the step counter honest */
  const jump = (act, p) => go(STEPS.findIndex((x) => x.act === act), p);
  const focus = () => (STEPS[i].step === 'marco_flagged' ? who() : null);
  return { next, prev, go, jump, remote, paint, focus };
})();
$('stNext').onclick = () => Story.next(); $('stPrev').onclick = () => Story.prev();

/* ---------- money lines: every payment draws itself on the floor ---------- */
function seatOf(pid) {
  for (const t of Object.values(S.tbl)) { const k = t.seats.findIndex((s) => s && s.playerId === pid); if (k >= 0) return { tid: t.id, k }; }
  return lastSeat[pid] || null;
}
function moneyLine(p) {
  const out = p.kind === 'cashout', held = p.status === 'held', amt = eur(p.amountEur).replace('€', '');
  Ambient.money({ kind: out ? 'cashout' : 'deposit', seat: seatOf(p.playerId), label: `${out ? '−' : '+'}€${amt} ${out ? 'bank' : 'card'}`,
    real: !!(p.stripe || p.obp), red: out && held });
  if (out && held) Ambient.held('HELD ' + eur(p.amountEur));
}

/* ---------- panels ---------- */
const fmtT = (ms) => { if (ms == null) return '—'; const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); const ss = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`; };
function spark(h) {
  const a = (h || []).slice(-40), n = Math.max(a.length, 2), y = (v) => 26 - (Math.min(100, v) / 100) * 24;
  const pts = a.map((v, i) => `${(i / (n - 1)) * 74},${y(v).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 74 28">${[40, 70, 85].map((v) => `<line class="th" x1="0" x2="74" y1="${y(v)}" y2="${y(v)}"/>`).join('')}<polyline points="${pts}"/></svg>`;
}
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const tno = (tid) => 'T' + (S.order.indexOf(tid) + 1);
function headline() {
  const hot = suspects().filter((s) => LV[s.level] >= 2), watch = suspects().filter((s) => s.level === 'watch');
  if (hot.length === 1) { const h = hot[0]; return `One player at ${tno(h.tableId || S.players[h.playerId]?.tableId)} <em>isn’t human</em>.`; }
  if (hot.length > 1) return `${NUM[hot.length] || hot.length} players <em>aren’t human</em>.`;
  if (watch.length) return `${NUM[watch.length] || watch.length} ${watch.length > 1 ? 'players are' : 'player is'} <em>worth a second look</em>.`;
  return 'The floor is <em>calm</em>.';
}
function paintPanel() {
  const hl = headline(), he = $('headline'); if (he._s !== hl) { he._s = hl; he.innerHTML = hl; }
  const top = suspects().filter((s) => s.level !== 'calm').slice(0, 3);
  const w = $('watch'), ws = JSON.stringify(top.map((s) => [s.playerId, Math.round(s.score), s.level, s.history?.length]));
  if (w._s !== ws) {
    w._s = ws;
    w.innerHTML = top.length ? top.map((s) => `<div class="wrow lv-${s.level}" data-p="${esc(s.playerId)}">
      <span class="wn">${esc(s.name)}</span><span class="wt">${esc(tno(s.tableId || S.players[s.playerId]?.tableId))}</span>
      <span class="ws">${Math.round(s.score)}</span><span class="wl">${s.level}</span></div>`).join('')
      : '<div class="empty-note">No one is being watched.</div>';
    w.querySelectorAll('.wrow').forEach((n) => (n.onclick = () => Story.jump('table', n.dataset.p)));
    $('watchN').textContent = top.length ? `${top.length} of ${Object.keys(S.susp).length} scored` : '';
  }
  const al = $('alerts'), as = JSON.stringify(S.alerts.map((a) => [a.playerId, a.to, a.t]));
  if (al._s !== as) { al._s = as; al.innerHTML = S.alerts.length ? S.alerts.slice(0, 3).map((a) => `<div class="fe lv-${esc(a.to)}"><time>${a.wall || fmtT(a.t)}</time><p>${esc(a.headline)}</p></div>`).join('') : '<div class="empty-note">Quiet. No alerts yet.</div>'; }
}
function paintKpi() {
  let seated = 0, seats = 0; for (const t of Object.values(S.tbl)) for (const s of t.seats) { seats++; if (s) seated++; }
  let risk = 0; for (const s of suspects()) if (LV[s.level] >= 2 && S.bal[s.playerId] != null) risk += S.bal[s.playerId];
  const held = S.holds.reduce((a, h) => a + (h.amountEur || 0), 0);
  $('kPlayers').textContent = `${seated}/${seats}`; $('kGgr').textContent = eur(S.totals.ggr);
  const k = $('kRisk'); k.textContent = eur(risk); k.classList.toggle('warm', risk > 0);
  $('kHeld').textContent = S.holds.length ? `${S.holds.length} · ${eur(held)}` : '0'; $('kHeld').classList.toggle('warm', S.holds.length > 0);
  $('clock').textContent = fmtT(S.t);
}
function paintSpeed() { document.documentElement.style.setProperty('--anim', (S.speed >= 50 ? 80 : S.speed >= 10 ? 220 : 450) + 'ms'); document.querySelectorAll('#speed button').forEach((b) => b.classList.toggle('on', +b.dataset.s === S.speed)); }

function flush() {
  raf = 0;
  if (dirty.tables.size || dirty.plan || dirty.panel) { FloorPlan.update(S, { focus: FOCUS() }); dirty.plan = false; if (ACT.act === 'table' && ACT.view) ACT.view.update(); }
  dirty.tables.clear();
  if (dirty.panel) { dirty.panel = false; paintPanel(); }
  if (dirty.kpi) { dirty.kpi = false; paintKpi(); paintSpeed(); }
}

/* ---------- controls ---------- */
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).catch(() => {});
function setSpeed(s) { S.speed = s; paintSpeed(); post('/api/speed', { speed: s }); }
document.querySelectorAll('#speed button').forEach((b) => (b.onclick = () => setSpeed(+b.dataset.s)));
const toggleLegend = () => ($('legend').hidden = !$('legend').hidden);
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); Story.next(); }
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); Story.prev(); }
  else if (k === 'escape') { Story.go(0); $('legend').hidden = true; }
  else if (k === 'f') Story.go(0);
  else if (k === 't' || k === 'j') { const s = topSuspect(); if (s) Story.jump(k === 't' ? 'table' : 'journey', s.playerId); }
  else if (k === 's') Story.jump('scale');
  else if (k === 'w') { if (ACT.act !== 'floor') Story.go(0); FloorPlan.setClose((close = !close)); }
  else if (k === '1') setSpeed(1); else if (k === '2') setSpeed(10); else if (k === '3') setSpeed(50);
  else if (k === 'r') { if (ACT.act === 'journey') return; /* journey.js: R = replay */ Story.go(0); post('/api/reset', { seed: 7 }); }
  else if (e.key === '?') toggleLegend();
});
$('keys').onclick = toggleLegend;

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
  Ambient.start($('amb')); loadSusp();
  try { const pr = await (await fetch('/api/presenter')).json(); if (pr && (pr.act || pr.step)) Story.remote(pr); } catch {}
  Story.paint();
  setInterval(() => { if (ACT.act === 'journey' && ACT.view) ACT.view.update(); }, 4000);
  const es = new EventSource('/api/stream');
  es.onmessage = (m) => { try {
    const ev = JSON.parse(m.data);
    apply(ev);
    if (['round_start','card','hole_reveal','decision','settle'].includes(ev.type)) dealShow.record(ev);
    if (ev.type === 'detector_config') paintRules(ev.data);
  } catch {} };
  void fetch('/api/detector/config').then((r) => r.ok ? r.json() : null).then((c) => c && paintRules({ config: c }));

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
  el.innerHTML = CAGE.slice(0, 4).map((x) => {
    const pl = (S.players && S.players[x.playerId]) || {}; const name = pl.name || String(x.playerId || '').replace(/^p_/, '');
    const out = x.kind === 'cashout', held = x.status === 'held'; const rails = [];
    if (x.stripe) rails.push(`<a class="rail ${held ? 'held' : ''}" href="${esc(x.stripe.dashboardUrl)}" target="_blank" rel="noopener">Stripe · ${held ? 'authorised, not captured' : esc(x.status)} ↗</a>`);
    else rails.push(`<span class="rail sim">${held ? 'held' : 'ledger · simulated'}</span>`);
    if (x.obp) {
      const from = BANKS[x.obp.bankId] || x.obp.bankId, to = x.obp.counterpartyBankId ? (BANKS[x.obp.counterpartyBankId] || x.obp.counterpartyBankId) : null;
      const n = (x.obp.transactionIds || [x.obp.transactionId]).filter(Boolean).length;
      rails.push(`<span class="rail">OBP ${x.obp.backend === 'local' ? 'local' : 'sandbox'} · ${out && to ? esc(from) + ' → ' + esc(to) : 'into ' + esc(from)}${n > 1 ? ' · ' + n + ' transfers' : ''}</span>`);
      if (out && x.obp.counterpartyBankId && x.obp.counterpartyBankId !== x.obp.bankId) rails.push('<span class="rail warn">different bank than the card</span>');
    }
    return `<div class="lrow ${held ? 'held' : ''}"><time>${x._time}</time><span class="ln">${esc(name)}</span>
      <span class="lk">${out ? 'Cash-out · bank transfer' : 'Deposit · card'}</span>
      <span class="la ${out ? 'out' : ''}">${out ? '−' : '+'}€${Number(x.amountEur).toLocaleString('en-US', { maximumFractionDigits: 2 })}</span><span class="lr">${rails.join('')}</span></div>`;
  }).join('');
}

/* Visual cards (slow deal). Stats stay on S.tbl. */
S.vis = {};
function visApply(ev) {
  const tid = ev.tableId, d = ev.data || {}, live = S.tbl[tid]; if (!live) return;
  const v = S.vis[tid] ??= { dealer: { cards: [] }, seats: (live.seats || []).map((s) => s ? { hands: [] } : null) };
  if (ev.type === 'round_start') {
    v.dealer = { cards: [] };
    v.seats = (live.seats || []).map((s) => s ? { hands: [] } : null);
    v.roundId = d.roundId;
  } else if (ev.type === 'card') {
    const c = d.faceUp === false ? null : d.card;
    if (d.to === 'dealer') v.dealer.cards.push(c);
    else {
      const s = (v.seats[d.seat] ??= { hands: [] });
      const h = (s.hands[d.handIndex] ??= { cards: [] });
      h.cards.push(c); if (d.total != null) h.total = d.total;
    }
  } else if (ev.type === 'hole_reveal') {
    const i = v.dealer.cards.indexOf(null);
    if (i >= 0) v.dealer.cards[i] = d.card; else v.dealer.cards.push(d.card);
  } else if (ev.type === 'decision' && d.action === 'split') {
    const hands = v.seats[d.seat]?.hands, hand = hands?.[d.handIndex];
    if (hand?.cards.length === 2) hands.splice(d.handIndex + 1, 0, { cards: [hand.cards.pop()] });
  }
  dirty.tables.add(tid); kick();
}
function paintedTbl() {
  const out = {};
  for (const [id, tbl] of Object.entries(S.tbl)) {
    const v = S.vis[id];
    if (!v) {
      out[id] = { ...tbl, dealer: { ...(tbl.dealer || {}), cards: [] },
        seats: (tbl.seats || []).map((s) => s ? { ...s, hands: (s.hands || []).map((h) => ({ ...h, cards: [] })) } : s) };
      continue;
    }
    out[id] = { ...tbl, dealer: { ...(tbl.dealer || {}), cards: v.dealer.cards },
      seats: (tbl.seats || []).map((s, i) => s ? { ...s, hands: v.seats[i]?.hands?.length ? v.seats[i].hands : [{ cards: [], bet: s.hands?.[0]?.bet }] } : s) };
  }
  return out;
}
const dealShow = (typeof createDealShow === 'function' ? createDealShow({ onApply: visApply, cardMs: 1000, holeMs: 1000, gapMs: 2000 }) : { record() {}, reset() {} });
let rulesRev = 0, rulesAt = null;
function paintRules(data) {
  const el = $('rulesChip'); if (!el) return;
  const cfg = data?.config || data || {};
  if (data?.config || data?.players) { rulesRev += 1; rulesAt = new Date(); }
  else if (!rulesRev) rulesRev = 1;
  const when = rulesAt ? rulesAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'default';
  el.textContent = `Detector rules v${rulesRev} · tuned by Lab ${when}`;
}
