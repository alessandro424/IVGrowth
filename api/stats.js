import { getStats } from '../lib/aircall.js';

// GET /api/stats?range=today|yesterday|7d
// Si DASHBOARD_PASSWORD está definido, exige la cabecera x-dashboard-key con ese valor.
export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pass = process.env.DASHBOARD_PASSWORD;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (pass && req.headers['x-dashboard-key'] !== pass) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ error: 'unauthorized' }));
  }
  try {
    const data = await getStats(url.searchParams.get('range') || 'today');
    res.setHeader('Cache-Control', 'private, max-age=0, no-store');
    res.statusCode = 200;
    res.end(JSON.stringify(data));
  } catch (e) {
    res.statusCode = 502;
    res.end(JSON.stringify({ error: e.message }));
  }
}
