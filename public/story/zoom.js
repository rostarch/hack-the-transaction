// Beat 4: money only — headline plus €80.8k → €3.2k, 0.8% friction, E → B. No table visuals.
const getJSON = (u, o) => fetch(u, o).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const postJSON = (u, b) => getJSON(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });
const k = (n) => '€' + (n / 1000).toFixed(1) + 'k';

export function mount(bus) {
  const sec = bus.el('beat4'); if (!sec) return;
  if (!document.querySelector('link[data-zoom]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/story/zoom.css'; l.dataset.zoom = '1'; document.head.appendChild(l);
  }
  sec.style.height = '';
  sec.innerHTML = `<div class="z-stage">
    <h2 class="z-h">Marco is one player. <em>Every table, every night.</em></h2>
    <div class="z-num">
      <div class="z-lab">Fraud at risk per month</div>
      <div class="z-row"><span class="z-from">€80.8k</span><span class="z-now">€3.2k</span></div>
      <div class="z-cards">
        <div class="z-card"><b class="z-fr">0.8%</b><span>real players bothered</span></div>
        <div class="z-card"><b class="z-gr">E → B</b><span>red-team grade</span></div>
      </div>
    </div>
  </div>`;
  let scale = null, scaleP = null, shown = false;
  const ensureScale = () => (scaleP ||= (async () => {
    const run = await postJSON('/api/scale/run', {});
    const app = await postJSON('/api/scale/apply', { suggestionId: 'all' });
    scale = { b: app?.before || run, a: app?.after }; return scale;
  })());
  const roll = (el, from, to, fmt, ms = 1400) => {
    const t0 = performance.now();
    const f = (t) => {
      const q = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - q, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (q < 1) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  };
  async function counter() {
    const sc = await ensureScale(); if (!sc?.a) return;
    const b = sc.b.exposureEurMonth, a = sc.a.exposureEurMonth;
    sec.querySelector('.z-from').textContent = k(b);
    roll(sec.querySelector('.z-now'), b, a, k);
    roll(sec.querySelector('.z-fr'), sc.b.frictionPct ?? 0, sc.a.frictionPct, (v) => v.toFixed(1) + '%');
    sec.querySelector('.z-gr').textContent = `${sc.b.grade} → ${sc.a.grade}`;
  }
  bus.progress('beat4', (p, r) => {
    const on = r.top < innerHeight && r.bottom > 0;
    if (on && !shown) { shown = true; ensureScale().then(counter); }
  });
}
