// End-to-end setup check. Run with `npm run check` while `npm run dev` is running.
// Verifies: Node version, server/.env presence, API health (direct), and the
// frontend-to-backend connection through the Vite dev proxy.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_URL = process.env.CHECK_API_URL ?? 'http://localhost:4000/api/health';
const WEB_URL = process.env.CHECK_WEB_URL ?? 'http://localhost:5173/api/health';

let failures = 0;

function report(ok, label, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` - ${detail}` : ''}`);
}

async function checkHealth(label, url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const body = await response.json().catch(() => null);
    if (!body) {
      report(false, label, `HTTP ${response.status} without a JSON body from ${url}`);
      return;
    }
    const db = body.database ?? {};
    const detail = `HTTP ${response.status}, database: ${db.status}` +
      (db.migrations ? `, migrations applied ${db.migrations.applied}, pending ${db.migrations.pending}` : '') +
      (db.hint ? ` (${db.hint})` : '');
    report(response.status === 200 && body.status === 'ok', label, detail);
  } catch (error) {
    report(false, label, `could not reach ${url} (${error.cause?.code ?? error.name})`);
  }
}

const [major, minor] = process.versions.node.split('.').map(Number);
report(major > 20 || (major === 20 && minor >= 11), 'Node.js >= 20.11', `found ${process.versions.node}`);
report(existsSync(path.join(root, 'server', '.env')), 'server/.env exists', 'copy server/.env.example if missing');
await checkHealth('API health (direct)', API_URL);
await checkHealth('Frontend -> backend via Vite proxy', WEB_URL);

console.log(failures === 0 ? '\nAll setup checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
