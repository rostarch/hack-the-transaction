// Loads ./.env (if present) into process.env without overriding existing vars. Never prints values.
import fs from 'node:fs';
import path from 'node:path';
const file = path.resolve(process.cwd(), '.env');
if (!process.env.HE_NO_DOTENV && fs.existsSync(file)) {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].replace(/\s+#.*$/, '').trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
    if (v && !v.endsWith('...') && process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
