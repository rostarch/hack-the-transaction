// Final "Now live" beat. QR and /join entry points have been removed from the UI.
export function mount() {
  if (!document.querySelector('link[data-live]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/story/qr.css'; l.dataset.live = '1'; document.head.appendChild(l);
  }
  if (document.getElementById('beat6')) return;
  const main = document.getElementById('story') || document.body;
  const s = document.createElement('section'); s.className = 'beat'; s.id = 'beat6';
  s.innerHTML = `<div class="qr-wrap"><div><h2>Now live</h2>
    <p>The floor is running. Open it to watch the detector work in real time.</p>
    <a href="/floor">Open the live floor →</a></div></div>`;
  main.appendChild(s);
}
