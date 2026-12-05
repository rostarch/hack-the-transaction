'use strict';
/* House Edge — the floor as an architectural plan (SVG). Pure view: app.js owns state and calls FloorPlan.update(S).
   Hook for the next run (ambient guests, money lines): FloorPlan.coords() returns plan-space points; FloorPlan.svg() the <svg>. */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const VB = { x: -10, y: 30, w: 1480, h: 940 };            // frame: salon + the halls around it, nothing cropped
  const ROOM = { x0: 130, y0: 90, x1: 1260, y1: 770 };            // inner wall face
  const M_PER_U = 12.4 / 1080;                                     // kept for coords() consumers; never drawn
  const R = 132, SEAT_R = 160, NAME_R = 174;                       // table radius, seat ring, label ring
  const SLOTS = [{ x: 340, y: 190 }, { x: 920, y: 190 }, { x: 340, y: 490 }, { x: 920, y: 490 }];
  const CAGE = { x: 1090, y: 90, w: 170, h: 150 };
  const DOOR = { x: 660, w: 90 };                                  // opening in the south wall
  const ROUL = [[1384, 250], [1384, 540]];
  const SLOT_N = 9, SLOT_Y0 = 150, SLOT_DY = 64;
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

  /* ---------- static drawing: a stylised product illustration, not CAD ---------- */
  function walls(g) {
    const { x0, y0, x1, y1 } = ROOM;
    // the salon: one soft rounded plate; the entrance is a gap in the rim
    mk('rect', { x: x0 - 10, y: y0 - 10, width: x1 - x0 + 20, height: y1 - y0 + 20, rx: 26, class: 'room-shadow' }, g);
    mk('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 18, class: 'room' }, g);
    mk('path', { d: `M${DOOR.x},${y1}H${x0 + 18}A18,18 0 0 1 ${x0},${y1 - 18}V${y0 + 18}A18,18 0 0 1 ${x0 + 18},${y0}H${x1 - 18}A18,18 0 0 1 ${x1},${y0 + 18}V${y1 - 18}A18,18 0 0 1 ${x1 - 18},${y1}H${DOOR.x + DOOR.w}`, class: 'rim' }, g);
    mk('rect', { x: DOOR.x + 8, y: y1 - 3, width: DOOR.w - 16, height: 6, rx: 3, class: 'mat' }, g);
    // the cage: a tucked-in counter, top-right corner
    const c = CAGE;
    mk('path', { d: `M${c.x},${c.y + 10}V${c.y + c.h - 14}A14,14 0 0 0 ${c.x + 14},${c.y + c.h}H${c.x + c.w - 8}`, class: 'cage-wall' }, g);
    mk('rect', { x: c.x + 24, y: c.y + c.h - 4, width: c.w - 56, height: 8, rx: 4, class: 'counter' }, g);
    mk('text', { x: c.x + c.w / 2 - 4, y: c.y + 70, class: 'zone c strong' }, g, 'The cage');
    mk('text', { x: c.x + c.w / 2 - 4, y: c.y + 88, class: 'zone c' }, g, 'cashier');
  }
  /* the rest of the casino: quiet, recognisable silhouettes, all inside the frame */
  function surroundings(g) {
    const { y0, y1 } = ROOM;
    // slots: one tidy bank of cabinets along the west hall, each with a lit screen
    for (let i = 0; i < SLOT_N; i++) {
      const y = SLOT_Y0 + i * SLOT_DY;
      mk('rect', { x: 18, y, width: 52, height: 48, rx: 8, class: 'cab' }, g);
      mk('rect', { x: 26, y: y + 8, width: 36, height: 20, rx: 4, class: 'screen' }, g);
      for (let r = 0; r < 3; r++) mk('rect', { x: 29 + r * 11, y: y + 11, width: 8, height: 14, rx: 2, class: 'reel' }, g);
      mk('rect', { x: 30, y: y + 34, width: 28, height: 5, rx: 2.5, class: 'btn' }, g);
    }
    mk('text', { x: 44, y: SLOT_Y0 - 16, class: 'zone c' }, g, 'Slots');
    // roulette: wheel + a small betting layout below it
    ROUL.forEach(([cx, cy]) => {
      mk('circle', { cx, cy, r: 52, class: 'bowl' }, g);
      const wg = mk('g', { class: 'wheel', 'data-cx': cx, 'data-cy': cy }, g);
      mk('circle', { cx, cy, r: 40, class: 'wheel-face' }, wg);
      for (let a = 0; a < 360; a += 360 / 18) { const r = (a * Math.PI) / 180; mk('path', { d: `M${f(cx + 28 * Math.cos(r))},${f(cy + 28 * Math.sin(r))}L${f(cx + 40 * Math.cos(r))},${f(cy + 40 * Math.sin(r))}`, class: 'pocket' }, wg); }
      mk('circle', { cx, cy, r: 26, class: 'wheel-hub' }, wg); mk('circle', { cx, cy, r: 6, class: 'spindle' }, wg);
      mk('rect', { x: cx - 34, y: cy + 66, width: 68, height: 96, rx: 8, class: 'layout' }, g);
      for (let j = 1; j < 4; j++) mk('line', { x1: cx - 34, y1: cy + 66 + j * 24, x2: cx + 34, y2: cy + 66 + j * 24, class: 'layout-line' }, g);
    });
    mk('text', { x: ROUL[0][0], y: ROUL[0][1] - 70, class: 'zone c' }, g, 'Roulette');
    // poker: an oval table with chairs, south-west hall
    const P = { x: 300, y: y1 + 92 };
    for (let i = 0; i < 4; i++) { mk('circle', { cx: P.x - 75 + i * 50, cy: P.y - 44, r: 9, class: 'chair' }, g); mk('circle', { cx: P.x - 75 + i * 50, cy: P.y + 44, r: 9, class: 'chair' }, g); }
    mk('rect', { x: P.x - 110, y: P.y - 30, width: 220, height: 60, rx: 30, class: 'poker' }, g);
    mk('rect', { x: P.x - 92, y: P.y - 16, width: 184, height: 32, rx: 16, class: 'poker-in' }, g);
    mk('text', { x: P.x - 136, y: P.y + 4, class: 'zone e' }, g, 'Poker');
    // bar: a long rounded counter with stools in front
    const B = { x: 880, y: y1 + 104, w: 360 };
    for (let x = B.x + 24; x < B.x + B.w; x += 42) mk('circle', { cx: x, cy: B.y - 26, r: 8, class: 'chair' }, g);
    mk('rect', { x: B.x, y: B.y - 12, width: B.w, height: 26, rx: 13, class: 'bar' }, g);
    for (let x = B.x + 40; x < B.x + B.w - 20; x += 64) mk('circle', { cx: x, cy: B.y + 1, r: 4, class: 'cup' }, g);
    mk('text', { x: B.x - 20, y: B.y + 5, class: 'zone e' }, g, 'Bar');
  }

  function drawTable(g, tid, name, i, c) {
    const tg = mk('g', { class: 'tbl-g', 'data-tid': tid }, g);
    mk('ellipse', { cx: c.x, cy: c.y + 52, rx: R * 1.75, ry: R * 1.45, fill: 'url(#lamp)', class: 'lamp' }, tg);
    const felt = `M${c.x - R},${c.y - 6}Q${c.x - R},${c.y - 16} ${c.x - R + 10},${c.y - 16}H${c.x + R - 10}Q${c.x + R},${c.y - 16} ${c.x + R},${c.y - 6}A${R},${R} 0 0 1 ${c.x - R},${c.y - 6}Z`;
    mk('path', { d: felt, class: 'felt-plan', filter: 'url(#soft)' }, tg);
    mk('path', { d: `M${c.x + R * 0.64},${c.y}A${R * 0.64},${R * 0.64} 0 0 1 ${c.x - R * 0.64},${c.y}`, class: 'hair' }, tg);
    mk('rect', { x: c.x - 30, y: c.y - 10, width: 60, height: 10, rx: 5, class: 'tray' }, tg);
    const label = mk('text', { x: c.x - R + 4, y: c.y - 34, class: 'tlabel' }, tg);
    mk('tspan', { class: 'tno' }, label, 'T' + (i + 1) + '  ');
    mk('tspan', {}, label, String(name || tid));
    const count = mk('text', { x: c.x + R - 4, y: c.y - 34, class: 'lbl e' }, tg, '0/7');
    const seats = [];
    for (let k = 0; k < 7; k++) {
      const p = seatXY(c, k), n = seatXY(c, k, NAME_R), cos = Math.cos(Math.PI - seatAngle(k));
      const sg = mk('g', { class: 'seat-g empty', 'data-k': k }, tg);
      const bloom = mk('circle', { cx: p.x, cy: p.y, r: 30, class: 'bloom' }, sg);
      const ring = mk('circle', { cx: p.x, cy: p.y, r: 6, class: 'ring' }, sg);
      const dot = mk('circle', { cx: p.x, cy: p.y, r: 4.5, class: 'dot' }, sg);
      // end seats (k=0 left, k=6 right) sit between adjacent tables — label under the dot, centered, so names never collide
      const end = (k === 0 || k === 6);
      const side = end ? 'c' : cos > 0.25 ? 's' : cos < -0.25 ? 'e' : 'c';
      const nx = end ? p.x : n.x, ny = end ? f(p.y + 14) : (side === 'c' ? f(n.y + 6) : n.y);
      const nm = mk('text', { x: nx, y: ny, class: 'sname ' + side, 'dominant-baseline': end || side === 'c' ? 'hanging' : 'central' }, sg);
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
    svg = mk('svg', { viewBox: `${VB.x} ${VB.y} ${VB.w} ${VB.h}`, class: 'plan', preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'Floor plan of the live blackjack salon' });
    svg._key = key;
    const defs = mk('defs', {}, svg);
    const grad = (id, col) => { const r = mk('radialGradient', { id }, defs); mk('stop', { offset: '0', 'stop-color': col, 'stop-opacity': '.55' }, r); mk('stop', { offset: '1', 'stop-color': col, 'stop-opacity': '0' }, r); };
    grad('bFlagged', '#E07A5F');
    const lamp = mk('radialGradient', { id: 'lamp' }, defs); // warm light pooling over each table
    [[0, '.26'], [0.5, '.09'], [1, '0']].forEach(([o, a]) => mk('stop', { offset: o, 'stop-color': '#F7F3EC', 'stop-opacity': a }, lamp));
    const sh = mk('filter', { id: 'soft', x: '-20%', y: '-20%', width: '140%', height: '150%' }, defs);
    mk('feDropShadow', { dx: 0, dy: 10, stdDeviation: 14, 'flood-color': '#000', 'flood-opacity': '.12' }, sh);
    surroundings(mk('g', { class: 'dimmed' }, svg));
    walls(mk('g', { class: 'arch' }, svg));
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
    svg.classList.toggle('spot', !!(opts.spotlight || opts.focus));
    for (const t of tables) {
      const v = view[t.id], tb = S.tbl[t.id]; if (!v || !tb) continue;
      let n = 0, hot = 0;
      tb.seats.forEach((s, k) => {
        const e = v.seats[k]; if (!e) return;
        const L = s ? (S.susp[s.playerId]?.level || 'calm') : 'empty';
        const turn = !!(s && tb.turn && tb.turn.seat === k);
        if (s) n++; if (L === 'review' || L === 'hold') hot = Math.max(hot, L === 'hold' ? 2 : 1);
        const foc = !!(s && opts.focus && s.playerId === opts.focus);
        const sig = (s ? s.playerId : '') + L + turn + foc;
        if (e.sig === sig) return; e.sig = sig;
        e.pid = s ? s.playerId : null;
        e.sg.setAttribute('class', 'seat-g ' + (s ? 'lv-' + L : 'empty') + (turn ? ' turn' : '') + (foc ? ' focus' : ''));
        e.nm.textContent = s ? s.name : '';
        e.bloom.setAttribute('fill', 'url(#bFlagged)');
      });
      v.count.textContent = n + '/7';
      const ft = opts.focus && tb.seats.some((s) => s && s.playerId === opts.focus);
      v.tg.setAttribute('class', 'tbl-g' + (hot === 2 ? ' t-hold' : hot ? ' t-review' : '') + (ft ? ' t-focus' : ''));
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
      slots: Array.from({ length: SLOT_N }, (_, i) => ({ x: 26, y: SLOT_Y0 + i * SLOT_DY + 8, w: 36, h: 20 })),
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
  let vbNow = [VB.x, VB.y, VB.w, VB.h], vbRaf = 0;
  function setClose(close) {
    if (!svg) return;
    const to = close ? [ROOM.x0 - 60, ROOM.y0 - 50, ROOM.x1 - ROOM.x0 + 120, ROOM.y1 - ROOM.y0 + 110] : [VB.x, VB.y, VB.w, VB.h];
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
