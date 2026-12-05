// node scripts/story-shots.mjs URL OUTDIR — screenshot every scroll-snap point of the story (1280x800)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const [url, dir, only = ''] = process.argv.slice(2); const W = 1280, H = 800;
const port = 9333 + Math.floor(Math.random() * 500);
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`, `--window-size=${W},${H}`, `--user-data-dir=/tmp/cdp-${port}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.length) break; } catch {} await sleep(250); }
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pend = new Map();
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Emulation.setDeviceMetricsOverride', { width: +W, height: +H, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await sleep(6000);
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
const ys = JSON.parse(await ev(`(()=>{const ys=[...document.querySelectorAll('.beat,.snap')].map(e=>Math.round(e.getBoundingClientRect().top+scrollY));return JSON.stringify([...new Set(ys)].sort((a,b)=>a-b));})()`));
if (only) ys.splice(0, ys.length, ...only.split(',').map(Number));
console.log('snap points', ys.join(','));
fs.mkdirSync(dir, { recursive: true });
for (let i = 0; i < ys.length; i++) {
  // glide there in steps so scroll-linked reveals fire like a real scroll
  const from = await ev('scrollY'); for (let k = 1; k <= 8; k++) { await ev(`document.documentElement.style.scrollSnapType='none';scrollTo(0,${Math.round(from + (ys[i] - from) * k / 8)})`); await sleep(120); }
  await sleep(2200);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const f = `${dir}/${only ? 'y' + ys[i] : 's' + String(i).padStart(2, '0')}.png`; fs.writeFileSync(f, Buffer.from(shot.result.data, 'base64')); console.log('saved', f, ys[i]);
}
ch.kill(); process.exit(0);
