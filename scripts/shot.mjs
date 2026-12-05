// node cdp-shot.mjs URL OUT [waitMs] [W] [H] [jsBeforeShot]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const [url, out, wait = '6000', W = '1440', H = '900', js = ''] = process.argv.slice(2);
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
await sleep(+wait);
if (js) { const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true }); if (r.result?.exceptionDetails) console.error('js error', JSON.stringify(r.result.exceptionDetails).slice(0, 300)); await sleep(1500); }
const logs = await send('Runtime.evaluate', { expression: 'JSON.stringify(window.__errs||[])' });
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('saved', out, logs.result?.result?.value);
ch.kill('SIGKILL'); process.exit(0);
