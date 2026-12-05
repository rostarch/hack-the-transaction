// Loads ./.env (if present) into process.env without overriding existing vars. Never prints values.
import fs from 'node:fs';
import path from 'node:path';
const file = path.resolve(process.cwd(), '.env');
if (fs.existsSync(file)) {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"#]*?)"?\s*$/);
    if (m && m[2] && !m[2].endsWith('...') && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
