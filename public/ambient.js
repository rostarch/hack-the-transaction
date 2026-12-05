'use strict';
/* House Edge — the living floor. One canvas over the plan, drawn in plan units through the SVG's CTM.
   Guests (faint grey), roulette spin, slot flickers, seat pulses, and the signature motion: money lines.
   Seeded RNG so a reset replays the same crowd. Only suspicion (and held money) gets colour. */
(function () {
  let seed = 7;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rr = (a, b) => a + (b - a) * rnd();
  const CORAL = '#E07A5F', INK = '28,27,25';
  let cv = null, ctx = null, C = null, svgRef = null, wheels = [], paused = false, last = 0, clock = 0, spin = 0, mono = 'monospace';
  let guests = [], walkers = [], lines = [], pulses = [], flick = null, nextFlick = 2, held = null;

  function refresh() {
    const s = window.FloorPlan && FloorPlan.svg(); if (!s) return false;
    if (s !== svgRef) { svgRef = s; C = FloorPlan.coords(); wheels = [...s.querySelectorAll('.wheel')]; if (!guests.length) crowd(); }
    return true;
  }
  /* ---------- walking ---------- */
  function route(a, b) {
    const G = C.graph.nodes, prev = { [a]: null }, q = [a];
    while (q.length) { const n = q.shift(); if (n === b) break; for (const m of G[n].adj) if (!(m in prev)) { prev[m] = n; q.push(m); } }
    const p = []; for (let n = b; n != null; n = prev[n]) p.unshift(n); return p;
  }
  const jit = (n, r) => { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r; return { x: n.x + Math.cos(a) * d, y: n.y + Math.sin(a) * d }; };
  function trip(g) {
    const G = C.graph.nodes, spots = Object.keys(G).filter((k) => G[k].spot && k !== g.at);
    const dest = spots[Math.floor(rnd() * spots.length)], path = route(g.at, dest).slice(1);
    g.path = path.map((k, i) => jit(G[k], i === path.length - 1 ? G[k].r : 9)); g.at = dest;
  }
  function crowd() {
    const G = C.graph.nodes, spots = Object.keys(G).filter((k) => G[k].spot), n = 0; /* no decorative wandering specks */
    guests = Array.from({ length: n }, () => {
      const at = spots[Math.floor(rnd() * spots.length)], p = jit(G[at], G[at].r);
      return { x: p.x, y: p.y, at, path: [], wait: rr(0, 14), v: rr(22, 62), a: rr(0.16, 0.34), r: rr(1.8, 2.8), ph: rr(0, 6.28) };
    });
  }
  function walk(g, dt) {
    if (!g.path.length) return true;
    const t = g.path[0], dx = t.x - g.x, dy = t.y - g.y, d = Math.hypot(dx, dy), s = g.v * dt;
    if (d <= s) { g.x = t.x; g.y = t.y; g.path.shift(); return !g.path.length; }
    g.x += (dx / d) * s; g.y += (dy / d) * s; return false;
  }
  function seatRoute(tid, k) {
    const seat = C.seats[tid] && C.seats[tid][k]; if (!seat) return null;
    const G = C.graph.nodes, ay = C.graph.aisleFor(tid);
    return [G.dout, G.din, { x: C.graph.midX, y: ay }, { x: seat.x, y: ay }, seat].map((p) => ({ x: p.x, y: p.y }));
  }
  /* ---------- frame ---------- */
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (paused || document.hidden || !refresh()) return;
    clock += dt;
    const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
    const m = svgRef.getScreenCTM(); if (!m) return;
    ctx.setTransform(dpr * m.a, 0, 0, dpr * m.d, dpr * (m.e - r.left), dpr * (m.f - r.top));
    // roulette: a slow, steady turn
    spin += dt * 0.32; const deg = (spin * 180) / Math.PI;
    for (const w of wheels) w.setAttribute('transform', `rotate(${deg.toFixed(2)} ${w.dataset.cx} ${w.dataset.cy})`);
    // slots: rare flicker
    if ((nextFlick -= dt) <= 0) { flick = { s: C.slots[Math.floor(rnd() * C.slots.length)], t: 0 }; nextFlick = rr(1.2, 4.5); }
    if (flick) { flick.t += dt; const on = Math.sin(flick.t * 70) > -0.2 && flick.t < 0.5;
      if (on) { ctx.fillStyle = `rgba(${INK},.09)`; ctx.fillRect(flick.s.x + 4, flick.s.y + 6, flick.s.w - 8, flick.s.h - 18); }
      if (flick.t > 0.5) flick = null; }
    // guests
    for (const g of guests) {
      if (g.wait > 0) { g.wait -= dt; g.x += Math.sin(clock * 0.5 + g.ph) * 2.2 * dt; g.y += Math.cos(clock * 0.37 + g.ph) * 1.6 * dt; if (g.wait <= 0) trip(g); }
      else if (walk(g, dt)) g.wait = rnd() < 0.15 ? rr(18, 34) : rr(2, 11);
      ctx.fillStyle = `rgba(${INK},${g.a})`; ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, 6.283); ctx.fill();
    }
    // players arriving / leaving: a brighter dot on the real path
    walkers = walkers.filter((w) => { const done = walk(w, dt); w.fade = done ? (w.fade || 0) + dt : 0;
      const a = 0.6 * (w.join && done ? Math.max(0, 1 - w.fade * 3) : !w.join && done ? Math.max(0, 1 - w.fade) : 1);
      ctx.fillStyle = `rgba(${INK},${a})`; ctx.beginPath(); ctx.arc(w.x, w.y, 3.2, 0, 6.283); ctx.fill(); return a > 0; });
    // settle pulses
    pulses = pulses.filter((p) => { const t = clock - p.t0; if (t < 0) return true; const k = t / 0.9; if (k >= 1) return false;
      ctx.strokeStyle = p.col; ctx.globalAlpha = (1 - k) * 0.5; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x, p.y, 7 + k * p.R, 0, 6.283); ctx.stroke(); ctx.globalAlpha = 1; return true; });
    drawLines(now);
    if (held) { const a = 0.75 + 0.25 * Math.sin(clock * 2.2);
      ctx.globalAlpha = a; ctx.fillStyle = CORAL; ctx.font = `500 13px ${mono}`; ctx.textAlign = 'center';
      ctx.fillText(held, C.cageLabel.x, C.cageLabel.y); ctx.globalAlpha = 1; }
  }
  function drawLines(now) {
    lines = lines.filter((l) => {
      const t = now - l.t0, k = Math.min(1, t / 900), e = 1 - Math.pow(1 - k, 3), fade = t < 4200 ? 1 : Math.max(0, 1 - (t - 4200) / 1800);
      if (fade <= 0) return false;
      const x = l.a.x + (l.b.x - l.a.x) * e, y = l.a.y + (l.b.y - l.a.y) * e, col = l.red ? CORAL : `rgb(${INK})`;
      ctx.globalAlpha = l.op * fade; ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1 / Math.max(0.3, ctx.getTransform().a / Math.min(2, devicePixelRatio || 1));
      ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(x, y); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, k < 1 ? 2.4 : 1.6, 0, 6.283); ctx.fill();
      if (k > 0.35) { ctx.globalAlpha = l.op * fade * Math.min(1, (k - 0.35) * 3); ctx.font = `400 11px ${mono}`; ctx.textAlign = l.b.x > l.a.x ? 'left' : 'right';
        ctx.fillText(l.label, x + (l.b.x > l.a.x ? 8 : -8), y - 6); }
      ctx.globalAlpha = 1; return true;
    });
  }
  /* ---------- public ---------- */
  window.Ambient = {
    start(canvas) { cv = canvas; ctx = cv.getContext('2d'); mono = getComputedStyle(document.documentElement).getPropertyValue('--mono') || mono; requestAnimationFrame(frame); },
    pause(p) { paused = !!p; last = 0; },
    reset() { seed = 7; guests = []; walkers = []; lines = []; pulses = []; held = null; svgRef = null; },
    join(tid, k) { if (!refresh()) return; const p = seatRoute(tid, k); if (p) walkers.push({ ...p[0], path: p.slice(1), v: 90, join: true }); },
    leave(tid, k) { if (!refresh()) return; const p = seatRoute(tid, k); if (p) { p.reverse(); walkers.push({ ...p[0], path: p.slice(1), v: 80, join: false }); } },
    pulse(tid, k, level) {
      if (!refresh() || rnd() < 0.3) return; const s = C.seats[tid] && C.seats[tid][k]; if (!s) return;
      pulses.push({ x: s.x, y: s.y, t0: clock + rr(0, 0.6), R: rr(10, 26), col: level === 'hold' || level === 'review' || level === 'watch' ? CORAL : `rgb(${INK})` });
    },
    /* kind: 'deposit' (entrance -> seat) | 'cashout' (seat -> cage). seat = {tid,k} or null. */
    money({ kind, seat, label, real, red }) {
      if (!refresh()) return; const G = C.graph.nodes, s = seat && C.seats[seat.tid] && C.seats[seat.tid][seat.k];
      const a = kind === 'cashout' ? (s || G.din) : C.entrance, b = kind === 'cashout' ? C.cage : (s || G.din);
      lines.push({ a, b, label, red: !!red, op: real ? 1 : 0.35, t0: performance.now() }); if (lines.length > 24) lines.shift();
    },
    held(text) { held = text || null; },
  };
})();
