// npm run demo: starts the casino server, waits for it, then launches marco_92 as a separate process.
import { spawn } from 'node:child_process';
const port = process.env.PORT || '3000';
const url = `http://localhost:${port}`;
const kids = [];
const run = (args, tag) => { const c = spawn(process.execPath, args, { stdio: 'inherit', env: process.env }); kids.push(c); c.on('exit', (code) => { if (tag === 'server') { console.log('server exited'); process.exit(code ?? 0); } }); return c; };
run(['src/server.js'], 'server');
for (let i = 0; i < 60; i++) { try { if ((await fetch(url + '/api/state')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
if (!process.argv.includes('--no-bot')) { console.log('[demo] launching marco_92 (separate process)'); run(['bots/marco.js', '--url', url, ...process.argv.slice(2).filter((a) => a !== '--no-bot')], 'bot'); }
console.log(`[demo] open ${url}/table`);
const stop = () => { kids.forEach((k) => k.kill('SIGINT')); setTimeout(() => process.exit(0), 300); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
