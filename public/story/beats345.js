// Beats 3-5 of the scroll story (C11B): THE CATCH, ZOOM OUT, CLOSE. mount(bus) from story.js.
// Presenter only scrolls. Each tall section has a sticky stage; sub-steps follow bus.progress().
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Math.round(n).toLocaleString('en-US');
const getJSON = (u, opt) => fetch(u, opt).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const postJSON = (u, body) => getJSON(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
const MARCO = 'p_marco_92';

function injectAssets() {
  if (document.querySelector('link[data-b345]')) return;
  const add = (href) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.dataset.b345 = '1'; document.head.appendChild(l); };
  add('https://fonts.googleapis.com/css2?family=Source+Serif+4:ital,opsz,wght@0,8..60,300..700;1,8..60,300..700&family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&display=swap');
  add('/story/beats345.css');
}

// Tall section with a sticky stage and one snap point per sub-step. Returns {stage, steps:[el]}.
function scaffold(section, n, cls) {
  section.classList.add('b345', cls);
  section.style.height = n * 100 + 'vh';
  section.innerHTML = Array.from({ length: n }, (_, i) => `<div class="b345-snap" style="top:${i * 100}vh"></div>`).join('')
    + `<div class="b345-stage"></div>`;
  return section.querySelector('.b345-stage');
}
// Map scroll progress to a sub-step index, toggling .on on [data-step] children (and .past on earlier ones).
function stepper(bus, id, stage, n, onStep) {
  let cur = -1;
  bus.progress(id, (p) => {
    const s = Math.max(0, Math.min(n - 1, Math.round(p * (n - 1))));
    if (s === cur) return; cur = s;
    stage.querySelectorAll('[data-step]').forEach((el) => {
      const k = +el.dataset.step; el.classList.toggle('on', k === s); el.classList.toggle('past', k < s);
    });
    stage.dataset.step = s; onStep?.(s);
  });
}
// Count a number up inside el (text) — calm ease-out.
function countTo(el, to, fmt, ms = 1100) {
  const from = +(el.dataset.v || 0); el.dataset.v = to; const t0 = performance.now();
  const f = (t) => { const k = Math.min(1, (t - t0) / ms); const e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(from + (to - from) * e); if (k < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}

export function mount(bus) {
  injectAssets();
  const b3 = bus.el('beat3'), b4 = bus.el('beat4'), b5 = bus.el('beat5');
  // S2: catch.js owns #beat3; S3: zoom.js owns #beat4
  void b3; void b4;
  if (b5) beat5(bus, b5);
}

const isMarco = (o) => o && (o.playerId === MARCO || o.name === 'marco_92');

function beat3(bus, section) {
  const stage = scaffold(section, 3, 'b345-catch');
  stage.innerHTML = `
    <div class="b345-eyebrow">The catch</div>
    <div class="b345-step c-held" data-step="0">
      <div class="c-who"><span class="c-dot"></span><b>marco_92</b> <span class="c-sub">asks to cash out</span></div>
      <div class="c-amount b345-fig">€—</div>
      <div class="c-stamp">HELD</div>
      <div class="c-why"></div>
      <div class="c-watch"><span class="c-pulse"></span><span class="c-watch-t">Watching marco_92… the detector is still collecting evidence.</span></div>
    </div>
    <div class="b345-step c-stripe" data-step="1">
      <h2 class="b345-h">Authorised. <em>Never captured.</em></h2>
      <div class="b345-card s-card">
        <div class="s-top"><span class="s-logo">stripe</span><span class="s-mode">test mode</span></div>
        <div class="s-amt b345-fig-s">€—</div>
        <div class="s-pill">Uncaptured · requires_capture</div>
        <dl>
          <dt>PaymentIntent</dt><dd class="s-pi mono">pi_…</dd>
          <dt>Description</dt><dd class="s-desc">Held by House Edge</dd>
          <dt>Radar list</dt><dd><span class="s-radar">House Edge flagged</span> <span class="s-radar-n">marco_92 added</span></dd>
        </dl>
      </div>
    </div>
    <div class="b345-step c-bank" data-step="2">
      <h2 class="b345-h">And the bank transfer <em>never leaves.</em></h2>
      <svg class="t-svg" viewBox="0 0 1000 300" aria-hidden="true">
        <path class="t-line t-gold" d="M190 150 C 330 150, 400 150, 470 150"/>
        <path class="t-line t-dead" d="M560 150 C 640 150, 700 150, 810 150"/>
        <g class="t-cut" transform="translate(515 150)"><circle r="34"/><text y="12" text-anchor="middle">✂</text></g>
        <g class="t-node" transform="translate(130 150)"><circle r="60"/><text y="10" text-anchor="middle">🏛</text></g>
        <g class="t-node t-far" transform="translate(870 150)"><circle r="60"/><text y="10" text-anchor="middle">🏦</text></g>
      </svg>
      <div class="t-labels">
        <div class="t-l"><b>Casino bank</b><span class="t-bank mono">houseedge01</span><span class="t-bal"></span></div>
        <div class="t-mid"><b class="t-red">Transfer not sent</b><span class="t-amt"></span></div>
        <div class="t-r"><b>Lumen Neobank</b><span class="mono">lumenneo01 · LT</span><span>his payout account</span></div>
      </div>
      <div class="t-foot"></div>
    </div>`;
  const $ = (s) => stage.querySelector(s);
  let hold = null, pay = null, proof = null, stripeInfo = null;

  function render() {
    const held = !!(hold || pay);
    stage.classList.toggle('is-held', held); section.classList.toggle('is-held', held);
    const amt = hold?.amountEur ?? pay?.amountEur;
    const reason = hold?.reason || (pay?.detail && !/^requires_capture|held$/.test(pay.detail) ? pay.detail : '') || 'plays like a card counter';
    if (held) {
      $('.c-amount').textContent = eur(amt); $('.s-amt').textContent = eur(amt); $('.t-amt').textContent = eur(amt) + ' stays put';
      $('.c-why').innerHTML = `Risk <b>${esc(hold?.risk ?? '90')}</b> / 100 · ${esc(reason)}`;
      $('.s-desc').textContent = `Held by House Edge: ${reason}`;
    }
    const pi = pay?.stripe?.paymentIntentId || hold?.payment?.stripe?.paymentIntentId;
    $('.s-pi').textContent = pi || (held ? 'simulated (Stripe off)' : 'pi_… waiting');
    const st = pay?.status || hold?.payment?.status;
    if (st && st !== 'requires_capture') $('.s-pill').textContent = st === 'held' ? 'Uncaptured · held' : `Uncaptured · ${st}`;
    if (stripeInfo?.radarList) $('.s-radar').title = stripeInfo.radarList;
    if (proof?.account) {
      const b = proof.account.balance; $('.t-bal').textContent = b ? `balance ${eur(+b.amount)}` : '';
      const dep = (proof.transactions || []).find((t) => /marco_92/.test(t.description || '') && +t.amount > 0);
      $('.t-foot').innerHTML = dep ? `Open Bank Project sandbox: his <b>${eur(+dep.amount)}</b> card deposit landed (tx <span class="mono">${esc(dep.id.slice(0, 8))}</span>). No outgoing transfer to Lumen.` : 'Open Bank Project sandbox: no outgoing transfer to Lumen Neobank.';
    }
  }
  async function load() {
    const [adm, sus, pr] = await Promise.all([getJSON('/admin/payments'), getJSON('/api/suspicion'), getJSON('/admin/obp/proof')]);
    if (adm) { stripeInfo = adm.stripe; pay = (adm.key || []).find((p) => isMarco(p) && p.kind === 'cashout' && /held|requires_capture/.test(p.status)) || pay; }
    if (sus) hold = (sus.holds || []).find(isMarco) || hold;
    if (pr && pr.account) proof = pr;
    render();
    return !!(hold || pay);
  }
  bus.on('hold', (ev) => { if (!isMarco(ev.data)) return; hold = ev.data; if (ev.data.payment) pay = ev.data.payment; render(); stamp(); load(); });
  bus.on('payment', (ev) => { const p = ev.data; if (isMarco(p) && p.kind === 'cashout' && /held|requires_capture/.test(p.status)) { pay = p; render(); } });
  bus.on('suspicion', (ev) => { if (!isMarco(ev.data) || hold || pay) return; $('.c-watch-t').textContent = `Watching marco_92… suspicion ${ev.data.score} / 100`; });
  // Re-slam the stamp each time the step comes into view.
  function stamp() { const s = $('.c-stamp'); s.classList.remove('slam'); void s.offsetWidth; s.classList.add('slam'); }
  stepper(bus, section.id, stage, 3, (s) => { if (s === 0 && (hold || pay)) stamp(); });
  load().then((ok) => { if (!ok) { const iv = setInterval(async () => { if (await load()) clearInterval(iv); }, 4000); } });
}
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
function miniTable(t, held) {
  const seats = (t.seats || []).filter((s) => s && s.playerId);
  const n = Math.max(7, seats.length);
  const dealer = (t.dealer?.cards || []).map((c) => card(c)).join('');
  const dots = seats.map((s) => {
    const a = Math.PI * (0.06 + 0.88 * (s.seat / (n - 1 || 1))); // fan along the lower rim
    const x = 50 - 44 * Math.cos(a), y = 30 + 54 * Math.sin(a);
    const cards = (s.hands?.[0]?.cards || []).slice(0, 2).map((c) => card(c)).join('');
    const flag = held.has(s.playerId) ? ' held' : '';
    return `<div class="f-seat${flag}" style="left:${x}%;top:${y}%"><div class="f-cards">${cards}</div><span class="f-dot" style="background:${esc(s.avatar || '#c9a96e')}"></span></div>`;
  }).join('');
  return `<div class="f-table"><div class="f-felt"><div class="f-dealer">${dealer}</div>${dots}</div><div class="f-name">${esc(t.name || t.id)}</div></div>`;
}
function card(c) {
  if (!c) return '<i class="f-card back"></i>';
  const red = c.suit === 'h' || c.suit === 'd' ? ' red' : '';
  return `<i class="f-card${red}">${esc(c.rank)}${SUIT[c.suit] || ''}</i>`;
}

function beat4(bus, section) {
  const stage = scaffold(section, 4, 'b345-zoom');
  stage.innerHTML = `
    <div class="b345-eyebrow">Zoom out</div>
    <div class="b345-step z-floor" data-step="0">
      <h2 class="b345-h">Marco is one player. <em>Every table, every night.</em></h2>
      <div class="f-grid"></div>
      <div class="f-count"></div>
    </div>
    <div class="b345-step z-num" data-step="1">
      <div class="z-label">Fraud a casino like this leaks, per month</div>
      <div class="z-row"><span class="b345-fig z-before z-exp-b">€80.8k</span><span class="z-arrow">→</span><span class="b345-fig z-after z-exp-a">€3.2k</span></div>
      <div class="z-note">with House Edge on top of Stripe</div>
    </div>
    <div class="b345-step z-num" data-step="2">
      <div class="z-label">Honest players who feel any friction</div>
      <div class="z-row"><span class="b345-fig z-after z-fr">0.8%</span></div>
      <div class="z-note">everyone else just plays</div>
    </div>
    <div class="b345-step z-num" data-step="3">
      <div class="z-label">Red-team grade, after one night of attacks</div>
      <div class="z-row"><span class="z-grade z-grade-b">E</span><span class="z-arrow">→</span><span class="z-grade z-grade-a">B</span></div>
      <div class="z-note z-roi"></div>
    </div>`;
  const $ = (s) => stage.querySelector(s);
  const held = new Set();
  bus.on('hold', (ev) => held.add(ev.data.playerId));
  let state = bus.snap(), visible = false, timer = null, scale = null, scaleP = null;

  function drawFloor() {
    if (!state?.tables) return;
    $('.f-grid').innerHTML = state.tables.map((t) => miniTable(t, held)).join('');
    const players = (state.players || []).length;
    $('.f-count').textContent = `${state.tables.length} tables · ${players} players live`;
  }
  async function poll() { const s = await getJSON('/api/state'); if (s) { state = s; drawFloor(); } }
  function ensureScale() {
    scaleP ||= (async () => {
      const run = await postJSON('/api/scale/run', {});
      const app = await postJSON('/api/scale/apply', { suggestionId: 'all' });
      scale = { before: app?.before || run, after: app?.after, roiPct: app?.roiPct, cost: app?.monthlyCostEur };
      return scale;
    })();
    return scaleP;
  }
  const k = (n) => '€' + (n / 1000).toFixed(1) + 'k';
  async function showStep(s) {
    if (s === 0) return;
    const sc = await ensureScale(); if (!sc?.after) return;
    if (s === 1) { $('.z-exp-b').textContent = k(sc.before.exposureEurMonth); $('.z-exp-a').dataset.v = sc.before.exposureEurMonth; countTo($('.z-exp-a'), sc.after.exposureEurMonth, k); }
    if (s === 2) { $('.z-fr').dataset.v = sc.before.frictionPct; countTo($('.z-fr'), sc.after.frictionPct, (v) => v.toFixed(1) + '%'); }
    if (s === 3) {
      $('.z-grade-b').textContent = sc.before.grade; $('.z-grade-a').textContent = sc.after.grade;
      if (sc.roiPct != null) $('.z-roi').textContent = `for about ${eur(sc.cost)} a month: ${Math.round(sc.roiPct).toLocaleString('en-US')}% return`;
    }
  }
  stepper(bus, section.id, stage, 4, showStep);
  // Live floor only while this beat is on screen (cheap polling of /api/state, plus card events nudge a redraw).
  bus.progress(section.id, (p, r) => {
    const on = r.top < innerHeight && r.bottom > 0;
    if (on && !visible) { visible = true; poll(); timer = setInterval(poll, 1200); ensureScale(); }
    if (!on && visible) { visible = false; clearInterval(timer); }
  });
  drawFloor();
}

function beat5(bus, section) {
  section.classList.add('b345', 'b345-close');
  section.innerHTML = `<div class="b345-stage cl-stage">
    <div class="cl-lamp"></div>
    <h1 class="cl-title">House Edge</h1>
    <p class="cl-tag">A risk layer on top of Stripe <em>for casinos.</em></p>
    <p class="cl-biz">Per-transaction pricing on screened payments, or a SaaS plan with nightly red-team runs.</p>
  </div>`;
  bus.progress(section.id, (p, r) => section.classList.toggle('on', r.top < innerHeight * 0.6));
}

export const _test = { eur, esc };
