import { checkDatabase } from '../services/health.service.js';

// GET /api/health
// 200 when the API and database are usable; 503 otherwise, with a body that explains why.
export async function getHealth(req, res) {
  const database = await checkDatabase();
  const healthy = database.status === 'ok' && database.migrations.pending === 0;

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    service: 'equipshare-api',
    serverTime: new Date().toISOString(),
    database,
  });
}
