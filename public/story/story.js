// House Edge scroll story — shell (orchestrator-owned). Loads beat modules and gives them one shared live bus.
// Beat module contract: export function mount(bus) — bus: { el(id), snap(), on(type, fn), progress(id, fn) }.
//   on(type, fn): live SSE events from /api/stream (type '*' = all). snap(): latest Snapshot (hello/snapshot).
//   progress(id, fn): fn(p) with p 0..1 as section #id scrolls through the viewport (for scroll-linked reveals).
const subs = {}; let snapshot = null;
const fire = (ev) => { for (const fn of [...(subs[ev.type] || []), ...(subs['*'] || [])]) { try { fn(ev); } catch (e) { console.error(e); } } };
const es = new EventSource('/api/stream');
es.onmessage = (m) => { const ev = JSON.parse(m.data); if (ev.type === 'hello' || ev.type === 'snapshot') snapshot = ev.data; fire(ev); };
const prog = [];
const bus = {
  el: (id) => document.getElementById(id),
  snap: () => snapshot,
  on(type, fn) { (subs[type] ||= []).push(fn); },
  progress(id, fn) { prog.push({ el: document.getElementById(id), fn }); tick(); },
};
function tick() {
  const vh = innerHeight;
  for (const { el, fn } of prog) { if (!el) continue; const r = el.getBoundingClientRect(); const p = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - vh))); try { fn(p, r); } catch (e) { console.error(e); } }
}
addEventListener('scroll', () => requestAnimationFrame(tick), { passive: true }); addEventListener('resize', tick);
window.HE = bus;
for (const m of ['./beats12.js', './beats345.js', './catch.js', './zoom.js', './qr.js']) import(m).then((mod) => mod.mount?.(bus)).catch((e) => console.warn('beat module not ready', m, e.message));
