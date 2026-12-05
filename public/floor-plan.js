'use strict';
/* House Edge — the floor as an architectural plan (SVG). Pure view: app.js owns state and calls FloorPlan.update(S).
   Hook for the next run (ambient guests, money lines): FloorPlan.coords() returns plan-space points; FloorPlan.svg() the <svg>. */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const VB = { w: 1400, h: 900 };
  const ROOM = { x0: 130, y0: 90, x1: 1260, y1: 770 };            // inner wall face
  const M_PER_U = 12.4 / 1080;                                     // 1 m = 87 u (unchanged drawing scale)
  const R = 132, SEAT_R = 164, NAME_R = 180;                       // table radius, seat ring, label ring
  const SLOTS = [{ x: 390, y: 190 }, { x: 850, y: 190 }, { x: 390, y: 490 }, { x: 850, y: 490 }];
  const CAGE = { x: 1090, y: 90, w: 170, h: 150 };
  const DOOR = { x: 660, w: 90 };
  const ROUL = [[1372, 290], [1380, 610]];                                  // opening in the south wall
  const f = (n) => Math.round(n * 10) / 10;
  const mk = (tag, attrs, parent, text) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };
  const seatAngle = (k) => ((15 + 25 * k) * Math.PI) / 180;          // dealer edge on top, seats sweep the arc below
  const seatXY = (c, k, r = SEAT_R) => ({ x: f(c.x + r * Math.cos(Math.PI - seatAngle(k))), y: f(c.y + r * Math.sin(seatAngle(k))) });

  let svg = null, tables = [], onSeat = null, onTable = null;
  const view = {}; // tid -> {g, seats:[{dot, ring, bloom, name, hit}], label, count}

  /* ---------- static drawing ---------- */
  function walls(g) {
    const t = 14, { x0, y0, x1, y1 } = ROOM;
    const outer = `M${x0 - t},${y0 - t}H${x1 + t}V${y1 + t}H${DOOR.x + DOOR.w}V${y1}H${x1}V${y0}H${x0}V${y1}H${DOOR.x}V${y1 + t}H${x0 - t}Z`;
    mk('path', { d: outer, class: 'wall' }, g);
    // door leaf + swing arc (opens inward)
    const hx = DOOR.x, hy = y1;
    mk('line', { x1: hx, y1: hy, x2: hx, y2: hy - DOOR.w, class: 'leaf' }, g);
    mk('path', { d: `M${hx},${hy - DOOR.w}A${DOOR.w},${DOOR.w} 0 0 1 ${hx + DOOR.w},${hy}`, class: 'swing' }, g);
    mk('text', { x: hx + DOOR.w / 2, y: y1 + 42, class: 'lbl c' }, g, 'ENTRANCE');
    // the cage: a small room with a counter grille facing the floor
    const c = CAGE;
    mk('path', { d: `M${c.x},${c.y}V${c.y + c.h}H${c.x + c.w}`, class: 'wall-thin' }, g);
    mk('line', { x1: c.x + 30, y1: c.y + c.h, x2: c.x + c.w - 30, y2: c.y + c.h, class: 'grille' }, g);
    for (let x = c.x + 36; x < c.x + c.w - 30; x += 12) mk('line', { x1: x, y1: c.y + c.h - 6, x2: x, y2: c.y + c.h + 6, class: 'tick' }, g);
    mk('text', { x: c.x + c.w / 2, y: c.y + 64, class: 'lbl c strong' }, g, 'THE CAGE');
    mk('text', { x: c.x + c.w / 2, y: c.y + 82, class: 'lbl c' }, g, 'CASHIER · STRIPE · OBP');
  }
  function dims(g) {
    const { x0, y0, x1, y1 } = ROOM, y = y0 - 52, x = x0 - 62;
    const tick = (ax, ay) => mk('line', { x1: ax - 5, y1: ay + 5, x2: ax + 5, y2: ay - 5, class: 'dim-tick' }, g);
    mk('line', { x1: x0 - 14, y1: y, x2: x1 + 14, y2: y, class: 'dim' }, g); tick(x0 - 14, y); tick(x1 + 14, y);
    mk('text', { x: (x0 + x1) / 2, y: y - 8, class: 'lbl c' }, g, ((x1 - x0 + 28) * M_PER_U).toFixed(2) + ' m');
    mk('line', { x1: x, y1: y0 - 14, x2: x, y2: y1 + 14, class: 'dim' }, g); tick(x, y0 - 14); tick(x, y1 + 14);
    mk('text', { x: x - 10, y: (y0 + y1) / 2, class: 'lbl c', transform: `rotate(-90 ${x - 10} ${(y0 + y1) / 2})` }, g, ((y1 - y0 + 28) * M_PER_U).toFixed(2) + ' m');
    // north arrow
    const n = { x: x1 - 36, y: y1 - 44 };
    mk('circle', { cx: n.x, cy: n.y, r: 18, class: 'hair' }, g);
    mk('path', { d: `M${n.x},${n.y - 18}L${n.x + 6},${n.y + 8}L${n.x},${n.y + 3}L${n.x - 6},${n.y + 8}Z`, class: 'north' }, g);
    mk('text', { x: n.x, y: n.y - 26, class: 'lbl c strong' }, g, 'N');
    // scale bar 0–1–2–5 m
    const sx = x0 + 24, sy = y1 - 22, u = 1 / M_PER_U;
    [[0, 1], [1, 2], [2, 4]].forEach(([a, b], i) => mk('rect', { x: sx + a * u, y: sy, width: (b - a) * u, height: 5, class: i % 2 ? 'bar-w' : 'bar-b' }, g));
    [0, 1, 2, 4].forEach((m) => mk('text', { x: sx + m * u, y: sy - 8, class: 'lbl c' }, g, m + (m === 4 ? ' m' : '')));
  }
  /* the rest of the casino: dimmed, no data, partly cropped by the viewport */
  function surroundings(g) {
    const { x0, y0, x1, y1 } = ROOM;
    // neighbouring room walls
    mk('path', { d: `M-400,${y0 - 14}H${x0 - 14}M${x1 + 14},${y0 - 14}H1900M-400,${y1 + 14}H${DOOR.x}M${DOOR.x + DOOR.w},${y1 + 14}H1900`, class: 'wall-thin' }, g);
    // slots: a row of cabinets along the west hall
    for (let i = -2; i < 13; i++) { const y = y0 - 40 + i * 58; mk('rect', { x: 14, y, width: 40, height: 46, rx: 3, class: 'furn' }, g); mk('circle', { cx: 64, cy: y + 23, r: 6, class: 'furn' }, g); }
    mk('text', { x: 40, y: y1 + 70, class: 'lbl c' }, g, 'SLOTS');
    // roulette wheels to the east
    ROUL.forEach(([cx, cy]) => {
      mk('circle', { cx, cy, r: 56, class: 'furn' }, g); const wg = mk('g', { class: 'wheel', 'data-cx': cx, 'data-cy': cy }, g);
      mk('circle', { cx, cy, r: 38, class: 'furn' }, wg); mk('circle', { cx, cy, r: 8, class: 'furn' }, wg);
      for (let a = 0; a < 360; a += 30) { const r = (a * Math.PI) / 180; mk('line', { x1: cx + 8 * Math.cos(r), y1: cy + 8 * Math.sin(r), x2: cx + 38 * Math.cos(r), y2: cy + 38 * Math.sin(r), class: 'furn' }, wg); }
      mk('rect', { x: cx - 30, y: cy + 64, width: 160, height: 60, rx: 4, class: 'furn' }, g);
    });
    mk('text', { x: 1372, y: 196, class: 'lbl c' }, g, 'ROULETTE');
    // bar along the south hall
    mk('path', { d: `M860,${y1 + 96}H1240A30,30 0 0 1 1270,${y1 + 126}V${y1 + 200}`, class: 'furn wide' }, g);
    for (let x = 880; x < 1240; x += 40) mk('circle', { cx: x, cy: y1 + 74, r: 8, class: 'furn' }, g);
    mk('text', { x: 820, y: y1 + 100, class: 'lbl e' }, g, 'BAR');
    // poker table, north-west, cropped
    mk('rect', { x: -60, y: -40, width: 220, height: 110, rx: 55, class: 'furn' }, g);
    for (let i = 0; i < 5; i++) mk('circle', { cx: -30 + i * 44, cy: 88, r: 8, class: 'furn' }, g);
    mk('text', { x: 50, y: 112, class: 'lbl c' }, g, 'POKER');
  }

  function drawTable(g, tid, name, i, c) {
    const tg = mk('g', { class: 'tbl-g', 'data-tid': tid }, g);
    mk('path', { d: `M${c.x - R},${c.y}H${c.x + R}A${R},${R} 0 0 1 ${c.x - R},${c.y}Z`, class: 'felt-plan' }, tg);
    mk('path', { d: `M${c.x + R * 0.62},${c.y}A${R * 0.62},${R * 0.62} 0 0 1 ${c.x - R * 0.62},${c.y}`, class: 'hair' }, tg);
    mk('rect', { x: c.x - 34, y: c.y + 5, width: 68, height: 11, class: 'tray' }, tg);
    mk('circle', { cx: c.x, cy: c.y - 18, r: 8, class: 'dealer-dot' }, tg);
    const label = mk('text', { x: c.x - R - 30, y: c.y - 30, class: 'tlabel' }, tg);
    mk('tspan', { class: 'tno' }, label, 'T' + (i + 1) + '  ');
    mk('tspan', {}, label, String(name || tid).toUpperCase());
    const count = mk('text', { x: c.x + R + 30, y: c.y - 30, class: 'lbl e' }, tg, '0/7');
    const seats = [];
    for (let k = 0; k < 7; k++) {
      const p = seatXY(c, k), n = seatXY(c, k, NAME_R), cos = Math.cos(Math.PI - seatAngle(k));
      const sg = mk('g', { class: 'seat-g empty', 'data-k': k }, tg);
      const bloom = mk('circle', { cx: p.x, cy: p.y, r: 30, class: 'bloom' }, sg);
      const ring = mk('circle', { cx: p.x, cy: p.y, r: 6, class: 'ring' }, sg);
      const dot = mk('circle', { cx: p.x, cy: p.y, r: 4.5, class: 'dot' }, sg);
      const nm = mk('text', { x: n.x, y: f(n.y + 3), class: 'sname ' + (cos > 0.3 ? 's' : cos < -0.3 ? 'e' : 'c') }, sg);
      if (Math.abs(cos) <= 0.3) nm.setAttribute('y', f(n.y + 9));
      const hit = mk('circle', { cx: p.x, cy: p.y, r: 14, class: 'hit' }, sg);
      seats.push({ sg, bloom, ring, dot, nm, hit, pid: null, sig: '' });
    }
    view[tid] = { tg, seats, count, c };
  }

  /* ---------- public ---------- */
  function build(host, list, handlers = {}) {
    onSeat = handlers.onSeat; onTable = handlers.onTable;
    const key = list.map((t) => t.id + ':' + t.name).join('|');
    if (svg && svg._key === key && host.contains(svg)) return svg;
    host.innerHTML = ''; for (const k in view) delete view[k];
    svg = mk('svg', { viewBox: `0 0 ${VB.w} ${VB.h}`, class: 'plan', preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'Floor plan of the live blackjack salon' });
    svg._key = key;
    const defs = mk('defs', {}, svg);
    const grad = (id, col) => { const r = mk('radialGradient', { id }, defs); mk('stop', { offset: '0', 'stop-color': col, 'stop-opacity': '.55' }, r); mk('stop', { offset: '1', 'stop-color': col, 'stop-opacity': '0' }, r); };
    grad('bAmber', '#e8a33d'); grad('bRed', '#e5484d');
    surroundings(mk('g', { class: 'dimmed' }, svg));
    walls(mk('g', { class: 'arch' }, svg));
    dims(mk('g', { class: 'annot' }, svg));
    const tg = mk('g', { class: 'tables' }, svg);
    tables = list.slice(0, SLOTS.length);
    tables.forEach((t, i) => drawTable(tg, t.id, t.name, i, SLOTS[i]));
    svg.addEventListener('click', (e) => {
      const s = e.target.closest('.seat-g'), t = e.target.closest('.tbl-g'); if (!t) return;
      const v = view[t.dataset.tid], pid = s && v.seats[+s.dataset.k].pid;
      if (pid && onSeat) onSeat(pid); else if (onTable) onTable(t.dataset.tid);
    });
    host.appendChild(svg);
    return svg;
  }

  /* paint live state: who sits where, and how suspicious they are. Cheap; called from app.js's rAF flush. */
  function update(S, opts = {}) {
    if (!svg) return;
    svg.classList.toggle('spot', !!opts.spotlight);
    for (const t of tables) {
      const v = view[t.id], tb = S.tbl[t.id]; if (!v || !tb) continue;
      let n = 0, hot = 0;
      tb.seats.forEach((s, k) => {
        const e = v.seats[k]; if (!e) return;
        const L = s ? (S.susp[s.playerId]?.level || 'calm') : 'empty';
        const turn = !!(s && tb.turn && tb.turn.seat === k);
        if (s) n++; if (L === 'review' || L === 'hold') hot = Math.max(hot, L === 'hold' ? 2 : 1);
        const sig = (s ? s.playerId : '') + L + turn;
        if (e.sig === sig) return; e.sig = sig;
        e.pid = s ? s.playerId : null;
        e.sg.setAttribute('class', 'seat-g ' + (s ? 'lv-' + L : 'empty') + (turn ? ' turn' : ''));
        e.nm.textContent = s ? s.name : '';
        e.bloom.setAttribute('fill', L === 'hold' ? 'url(#bRed)' : 'url(#bAmber)');
      });
      v.count.textContent = n + '/7';
      v.tg.setAttribute('class', 'tbl-g' + (hot === 2 ? ' t-hold' : hot ? ' t-review' : ''));
    }
  }

  /* next-run hook: plan-space coordinates (viewBox units) for guests and money lines */
  function coords() {
    const seats = {};
    tables.forEach((t) => { const v = view[t.id]; if (v) seats[t.id] = v.seats.map((_, k) => seatXY(v.c, k)); });
    return {
      viewBox: { ...VB }, room: { ...ROOM }, metresPerUnit: M_PER_U, seats,
      tables: Object.fromEntries(tables.map((t) => [t.id, { ...view[t.id].c, r: R }])),
      entrance: { x: DOOR.x + DOOR.w / 2, y: ROOM.y1 + 7 },
      cage: { x: CAGE.x + CAGE.w / 2, y: CAGE.y + CAGE.h + 18 },  // the counter window, floor side
      cageLabel: { x: CAGE.x + CAGE.w / 2, y: CAGE.y + 116 },
      slots: Array.from({ length: 15 }, (_, i) => ({ x: 14, y: ROOM.y0 - 40 + (i - 2) * 58, w: 40, h: 46 })),
      wheels: ROUL.map(([x, y]) => ({ x, y })),
      graph: walkGraph(),
    };
  }
  /* aisles guests walk along (plan units). Spots (s:1) are where they linger; r = scatter radius. */
  function walkGraph() {
    const { x0, y1, x1 } = ROOM, dx = DOOR.x + DOOR.w / 2, mid = (SLOTS[0].x + SLOTS[1].x) / 2;
    const N = {
      din: [dx, y1 - 26], dout: [dx, y1 + 34], a1: [mid, 405], a2: [mid, 718], a3: [x0 + 50, 405], a4: [x1 - 60, 405],
      a5: [x0 + 60, 726], a6: [x1 - 70, 726], cq: [CAGE.x + CAGE.w / 2, CAGE.y + CAGE.h + 46], hw: [92, y1 + 34], he: [x1 + 34, y1 + 34],
      sl1: [92, 160], sl2: [92, 400], sl3: [92, 640], bar1: [930, y1 + 52], bar2: [1160, y1 + 52], ro1: [x1 + 40, 380], ro2: [x1 + 40, 520],
      w1: [mid, 140], w2: [mid, 560], w3: [x0 + 50, 560],
    };
    const spots = { cq: 26, sl1: 30, sl2: 30, sl3: 30, bar1: 50, bar2: 50, ro1: 24, ro2: 24, w1: 30, w2: 30, w3: 30, a5: 30, a6: 30 };
    const E = 'din-dout din-a2 a2-a1 a1-a3 a1-a4 a2-a5 a2-a6 a5-a3 a6-a4 a4-cq a1-w1 a1-w2 a2-w2 a3-w3 a5-w3 dout-hw dout-bar1 bar1-bar2 bar2-he hw-sl3 sl3-sl2 sl2-sl1 he-ro2 ro2-ro1';
    const nodes = {};
    for (const k in N) nodes[k] = { x: N[k][0], y: N[k][1], r: spots[k] || 10, spot: !!spots[k], adj: [] };
    for (const e of E.split(' ')) { const [p, q] = e.split('-'); nodes[p].adj.push(q); nodes[q].adj.push(p); }
    return { nodes, aisleFor: (tid) => (view[tid] && view[tid].c.y < 400 ? 405 : 718), midX: mid };
  }
  /* W: wide (whole drawing) vs close (the salon only). Animated viewBox; ambient follows via getScreenCTM. */
  let vbNow = [0, 0, VB.w, VB.h], vbRaf = 0;
  function setClose(close) {
    if (!svg) return;
    const to = close ? [ROOM.x0 - 80, ROOM.y0 - 70, ROOM.x1 - ROOM.x0 + 160, ROOM.y1 - ROOM.y0 + 150] : [0, 0, VB.w, VB.h];
    const from = vbNow.slice(), t0 = performance.now(); cancelAnimationFrame(vbRaf);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 450), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      vbNow = from.map((v, i) => v + (to[i] - v) * e); svg.setAttribute('viewBox', vbNow.map(f).join(' '));
      if (k < 1) vbRaf = requestAnimationFrame(step);
    };
    vbRaf = requestAnimationFrame(step);
  }
  /* convert plan coordinates to client pixels (for HTML overlays) */
  function toScreen(pt) {
    if (!svg) return null; const m = svg.getScreenCTM(); if (!m) return null;
    const p = svg.createSVGPoint(); p.x = pt.x; p.y = pt.y; const r = p.matrixTransform(m); return { x: r.x, y: r.y };
  }

  window.FloorPlan = { build, update, coords, toScreen, setClose, svg: () => svg };
})();
