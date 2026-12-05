// Beat 4 (S3): zoom out. Owns #beat4. 4 big tables -> ~40 mini tables -> counter EUR 80.8k -> EUR 3.2k.
const getJSON = (u, o) => fetch(u, o).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const postJSON = (u, b) => getJSON(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });
const MARCO = 'p_marco_92', GREYS = ['#B9AFA0', '#A39A8C', '#CFC6B8', '#8F9A8A', '#C9B8A2', '#9C948A', '#D8CDBB'];
const k = (n) => '€' + (n / 1000).toFixed(1) + 'k';

export function mount(bus) {
  const sec = bus.el('beat4'); if (!sec) return;
  if (!document.querySelector('link[data-zoom]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/story/zoom.css'; l.dataset.zoom = '1'; document.head.appendChild(l);
  }
  const minis = Array.from({ length: 40 }, (_, i) => `<div class="z-m">${i % 9 === 4 || i === 21 || i === 33 ? '<i style="left:' + (20 + (i * 7) % 50) + '%;top:' + (30 + (i * 11) % 30) + '%"></i>' : ''}</div>`).join('');
  sec.innerHTML = `<div class="z-stage" data-s="0">
    <h2 class="z-h">Marco is one player. <em>Every table, every night.</em></h2>
    <div class="z-layer z-big"></div>
    <div class="z-layer z-grid">${minis}</div>
    <div class="z-layer z-num">
      <div class="z-lab">Fraud at risk per month</div>
      <div class="z-row"><span class="z-from">€80.8k</span><span class="z-now">€80.8k</span></div>
      <div class="z-cards"><div class="z-card"><b class="z-fr">0.8%</b><span>real players bothered</span></div>
        <div class="z-card"><b class="z-gr">E → B</b><span>red-team grade</span></div></div>
    </div></div>`;
  const stage = sec.querySelector('.z-stage'), big = sec.querySelector('.z-big');
  let state = bus.snap(), flagged = new Set(), scale = null, scaleP = null, cur = -1, shown = 0;

  const draw = () => {
    const tabs = (state?.tables || []).slice(0, 4);
    const list = tabs.length ? tabs : [{ id: 't1', name: 'Salon Privé', seats: [] }, { id: 't2', name: 'Emerald', seats: [] }, { id: 't3', name: 'Monaco', seats: [] }, { id: 't4', name: 'Riviera', seats: [] }];
    big.innerHTML = list.map((t) => {
      const seats = (t.seats || []).filter((s) => s.playerId);
      const n = 7;
      const dots = Array.from({ length: n }, (_, i) => {
        const s = seats.find((x) => x.seat === i); const a = Math.PI * (0.06 + 0.88 * (i / (n - 1)));
        const x = 50 - 46 * Math.cos(a), y = 48 + 46 * Math.sin(a);
        const cls = s?.playerId === MARCO ? 'marco' : flagged.has(s?.playerId) ? 'flag' : '';
        return `<span class="z-seat ${cls}" style="left:${x}%;top:${y}%;background:${s ? GREYS[i % GREYS.length] : 'transparent'};${s ? '' : 'border-style:dashed;border-color:#CFC6B8'}"></span>`;
      }).join('');
      return `<div class="z-t"><div class="z-felt"></div>${dots}<div class="z-name">${t.name || t.id}</div></div>`;
    }).join('');
  };
  const poll = async () => {
    const [s, sus] = await Promise.all([getJSON('/api/state'), getJSON('/api/suspicion')]);
    if (s) state = s;
    if (sus) flagged = new Set((sus.players || []).filter((p) => p.level === 'review' || p.level === 'hold').map((p) => p.playerId));
    draw();
  };
  bus.on('suspicion', (ev) => { const d = ev.data || {}; if (d.level === 'review' || d.level === 'hold') flagged.add(d.playerId); else if (d.playerId) flagged.delete(d.playerId); draw(); });
  const ensureScale = () => (scaleP ||= (async () => {
    const run = await postJSON('/api/scale/run', {}); const app = await postJSON('/api/scale/apply', { suggestionId: 'all' });
    scale = { b: app?.before || run, a: app?.after }; return scale;
  })());
  const roll = (el, from, to, fmt, ms = 1400) => { const t0 = performance.now(); const f = (t) => { const q = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - q, 3); el.textContent = fmt(from + (to - from) * e); if (q < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); };
  async function counter() {
    const sc = await ensureScale(); if (!sc?.a) return;
    const b = sc.b.exposureEurMonth, a = sc.a.exposureEurMonth;
    sec.querySelector('.z-from').textContent = k(b); roll(sec.querySelector('.z-now'), b, a, k);
    roll(sec.querySelector('.z-fr'), sc.b.frictionPct ?? 0, sc.a.frictionPct, (v) => v.toFixed(1) + '%');
    sec.querySelector('.z-gr').textContent = `${sc.b.grade} → ${sc.a.grade}`;
  }
  let timer = null, visible = false;
  bus.progress('beat4', (p, r) => {
    const s = p < 0.3 ? 0 : p < 0.65 ? 1 : 2;
    if (s !== cur) { cur = s; stage.dataset.s = s; if (s === 2 && !shown) { shown = 1; counter(); } }
    const on = r.top < innerHeight && r.bottom > 0;
    if (on && !visible) { visible = true; poll(); timer = setInterval(poll, 2000); ensureScale(); }
    if (!on && visible) { visible = false; clearInterval(timer); }
  });
  draw();
}
