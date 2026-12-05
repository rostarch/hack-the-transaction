// S2: beat 3 "the catch" — real Stripe PaymentIntent + technical OBP trail. Owns #beat3.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (n) => '€' + Number(n).toLocaleString('en-IE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const getJSON = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const isMarco = (o) => o && (o.name === 'marco_92' || /marco/i.test(o.playerId || ''));
const bankSvg = `<svg viewBox="0 0 84 84" fill="none" stroke="#1C1B19" stroke-width="3" stroke-linejoin="round"><path d="M8 32 42 12l34 20z"/><path d="M16 36v26M32 36v26M52 36v26M68 36v26M8 66h68M4 74h76"/></svg>`;
const walletSvg = `<svg viewBox="0 0 84 84" fill="none" stroke="#1C1B19" stroke-width="3" stroke-linejoin="round"><rect x="8" y="22" width="68" height="46" rx="10"/><path d="M8 34h68M56 46h20v12H56a6 6 0 0 1 0-12z"/><circle cx="62" cy="52" r="2"/></svg>`;

export function mount(bus) {
  const sec = bus.el('beat3'); if (!sec) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/story/catch.css'; document.head.appendChild(l);
  sec.classList.add('ct');
  sec.innerHTML = `<div class="ct-stage"><div class="ct-eye">The catch</div>
    <div class="ct-step" data-s="0"><div class="ct-who"><b>marco_92</b> asks to cash out</div><div class="ct-amt"></div><div class="ct-stamp">HELD</div><div class="ct-why"></div></div>
    <div class="ct-step" data-s="1"><h2 class="ct-h">Authorised. <em>Never captured.</em></h2>
      <div class="ct-card"><div class="ct-top"><span class="ct-logo">stripe</span><span>test mode · <span class="ct-created"></span></span></div>
        <div><span class="ct-cardamt"></span><span class="ct-pill">Uncaptured</span></div>
        <dl><dt>PaymentIntent</dt><dd class="mono ct-pi"></dd><dt>Customer</dt><dd class="mono ct-cus"></dd>
        <dt>Risk score</dt><dd><b class="ct-risk"></b> / 100</dd><dt>Why</dt><dd><ol class="ct-reasons"></ol></dd>
        <dt>capture_method</dt><dd class="mono">manual</dd></dl>
        <div class="ct-btns"><button class="ct-btn" disabled>Release / Refund</button><a class="ct-link" target="_blank" rel="noopener">View in Stripe →</a></div>
        <div class="ct-sample"></div></div></div>
    <div class="ct-step" data-s="2"><h2 class="ct-h">The bank transfer <em>never leaves.</em></h2>
      <div class="ct-flow"><div class="ct-node">${bankSvg}<b>House Edge</b><span class="mono ct-from">houseedge01</span></div>
        <div class="ct-tx"></div><div class="ct-node">${walletSvg}<b>Lumen Neobank</b><span class="mono">lumenneo01</span></div></div>
      <div class="ct-call mono ct-callt"></div><div class="ct-meta ct-dep"></div></div></div>`;
  const $ = (s) => sec.querySelector(s);
  let hold = null, pay = null, sus = null, proof = null, dep = null, last = null;
  const heldCash = (p) => p && p.kind === 'cashout' && p.stripe?.paymentIntentId && ['held', 'requires_capture'].includes(p.status);

  function data() {
    const p = pay || last;
    if (!hold && !p) return { amountEur: 2575, risk: 89, example: true,
      stripe: { paymentIntentId: 'pi_example_marco92', customerId: 'cus_example_marco92' },
      reasons: ['Bets big exactly when the deck is hot', 'Plays like a textbook: 100% perfect', 'Acts like a metronome'], t: Date.now() };
    const risk = hold?.risk ?? sus?.score ?? (p ? +(p.risk ?? p.stripe?.risk ?? 0) : 0) ?? 0;
    const h = hold || {};
    const reasons = (sus?.reasons || []).map((r) => r.label || r).filter(Boolean);
    return { amountEur: h.amountEur ?? p?.amountEur, risk: risk || h.risk,
      stripe: p?.stripe || h.payment?.stripe || null,
      reasons: reasons.length ? reasons : (h.reason ? [h.reason] : []), t: p?.t || Date.now() };
  }
  function render() {
    const d = data();
    const link = $('.ct-link');
    if (!d) {
      $('.ct-amt').textContent = 'waiting for hold';
      $('.ct-cardamt').textContent = 'waiting for hold';
      $('.ct-why').textContent = 'The detector has not held a cash-out yet.';
      $('.ct-pi').textContent = 'waiting for hold';
      $('.ct-cus').textContent = '—';
      $('.ct-risk').textContent = '—';
      $('.ct-reasons').innerHTML = '';
      $('.ct-created').textContent = '';
      $('.ct-sample').textContent = '';
      $('.ct-tx').innerHTML = '';
      $('.ct-callt').textContent = '';
      $('.ct-dep').textContent = '';
      if (link) { link.hidden = true; link.removeAttribute('href'); }
      return;
    }
    const R = [...d.reasons];
    const pi = d.stripe?.paymentIntentId;
    const cus = d.stripe?.customerId;
    const amt = d.amountEur;
    $('.ct-amt').textContent = amt != null ? eur(amt) : 'waiting for hold';
    $('.ct-cardamt').textContent = amt != null ? eur(amt) : 'waiting for hold';
    $('.ct-why').textContent = d.risk != null && R[0] ? `Risk ${d.risk} / 100 · ${R[0]}` : (R[0] || 'waiting for hold');
    $('.ct-pi').textContent = pi || 'waiting for hold';
    $('.ct-cus').textContent = cus || '—';
    $('.ct-risk').textContent = d.risk ?? '—';
    $('.ct-reasons').innerHTML = R.slice(0, 3).map((r) => `<li>${esc(r)}</li>`).join('');
    $('.ct-created').textContent = d.t ? new Date(d.t).toLocaleString('en-GB') : '';
    if (pi && /^pi_/.test(pi) && !/YzLk2eZvKYlo|waiting|example/.test(pi)) {
      link.hidden = false;
      link.href = `https://dashboard.stripe.com/test/payments/${pi}`;
      $('.ct-sample').textContent = '';
    } else {
      link.hidden = true;
      link.removeAttribute('href');
      $('.ct-sample').textContent = pi ? '' : 'waiting for hold';
    }
    if (amt == null) { $('.ct-tx').innerHTML = ''; $('.ct-callt').textContent = ''; return; }
    const cents = Math.round(amt * 100), a = Math.floor(cents / 3), b = Math.floor(cents / 3), c = cents - a - b;
    const from = proof?.account?.id;
    const ts = new Date(d.t);
    $('.ct-tx').innerHTML = [a, b, c].map((v, i) => `<div class="ct-row"><span class="x">✕</span><span class="a">${eur(v / 100)}</span>
      <span><span class="s">Blocked: House Edge decision HOLD, risk ${esc(d.risk ?? '—')}</span><br><span class="t mono">transfer ${i + 1}/3 · ${new Date(+ts + i * 1500).toLocaleTimeString('en-GB')}</span></span></div>`).join('');
    $('.ct-from').textContent = from ? ('houseedge01 · ' + from.slice(0, 12)) : 'houseedge01';
    $('.ct-callt').textContent = from
      ? `POST /obp/v5.1.0/banks/houseedge01/accounts/${from}/owner/transaction-request-types/SANDBOX_TAN/transaction-requests → lumenneo01`
      : 'Waiting for the casino operating account…';
    $('.ct-dep').innerHTML = `Split under €1,000 because the sandbox needs a 2nd approver at €1,000+. ${eur(cents / 100)} = ${[a, b, c].map((v) => eur(v / 100)).join(' + ')}. ` +
      (dep ? `Marco's deposit: OBP tx <span class="mono">${esc(dep)}</span>.` : '');
  }
  async function load() {
    const [adm, s, pr] = await Promise.all([getJSON('/admin/payments'), getJSON('/api/suspicion'), getJSON('/admin/obp/proof')]);
    if (adm) {
      const key = adm.key || [];
      pay = key.find((p) => isMarco(p) && heldCash(p)) || pay;
      last = key.find(heldCash) || last;
      dep = key.find((p) => isMarco(p) && p.kind === 'deposit' && p.obp?.transactionId)?.obp.transactionId || dep;
    }
    if (s) { const m = (s.holds || []).find(isMarco); if (m) hold = m; const pl = (s.players || []).find?.(isMarco); if (pl) sus = pl; }
    if (pr?.account) proof = pr;
    render();
  }
  bus.on('hold', (ev) => { if (!isMarco(ev.data)) return; hold = ev.data; if (ev.data.payment) pay = ev.data.payment; render(); load(); });
  bus.on('payment', (ev) => { const p = ev.data; if (heldCash(p)) { last = p; if (isMarco(p)) pay = p; render(); } });
  const steps = [...sec.querySelectorAll('.ct-step')];
  bus.progress('beat3', (p) => { const i = Math.min(2, Math.floor(p * 3)); steps.forEach((e, k) => e.classList.toggle('on', k === i)); });
  render(); load(); setInterval(load, 8000);
}
