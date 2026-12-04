import { apiRequest } from './client.js';

// report: { targetType: 'booking' | 'equipment' | 'user', targetId, category, description }
export async function fileReport(report) {
  return (await apiRequest('/reports', { method: 'POST', body: report })).report;
}

// Returns { items } of the signed-in user's own reports.
export function listMyReports({ signal } = {}) {
  return apiRequest('/reports/mine', { signal });
}
