// QR beats (S3): corner panel on #beat2 and a final "Now live" beat #beat6. Client-side QR, no CDN.
import { qrMatrix } from './qrcode.js';

function svg(text) {
  const m = qrMatrix(text), n = m.length; let d = '';
  m.forEach((row, r) => row.forEach((x, c) => { if (x) d += `M${c} ${r}h1v1h-1z`; }));
  return `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path d="${d}" fill="#1C1B19"/></svg>`;
}

export function mount(bus) {
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/story/qr.css'; document.head.appendChild(l);
  const url = `${location.origin}/join`;
  let code; try { code = svg(url); } catch (e) { console.warn('qr failed', e.message); return; }

  const addPanel = (tries = 0) => {
    const stage = document.querySelector('#beat2 .b2-stage') || document.querySelector('#beat2 [class*="stage"]');
    if (!stage) { if (tries < 40) setTimeout(() => addPanel(tries + 1), 250); return; }
    if (stage.querySelector('.qr-panel')) return;
    if (getComputedStyle(stage).position === 'static') stage.style.position = 'relative';
    const p = document.createElement('div'); p.className = 'qr-panel';
    p.innerHTML = `${code}<div><b>Scan to sit at this table</b><small>${location.host}/join</small></div>`;
    stage.appendChild(p);
  };
  addPanel();

  const main = document.getElementById('story') || document.body;
  if (!document.getElementById('beat6')) {
    const s = document.createElement('section'); s.className = 'beat'; s.id = 'beat6';
    s.innerHTML = `<div class="qr-wrap"><div><h2>Now live</h2><p>Grab a seat at a real table. The detector is watching you too.</p>
      <a href="/floor">Open the live floor →</a><div class="qr-url">${url}</div></div><div class="qr-big">${code}</div></div>`;
    main.appendChild(s);
  }
}
