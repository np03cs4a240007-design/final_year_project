import { apiRequest } from './client.js';

// Builds ?a=1&b=2 from an object, leaving out empty values.
function query(params) {
  const search = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''));
  const text = search.toString();
  return text ? `?${text}` : '';
}

export async function getDashboard({ signal } = {}) {
  return (await apiRequest('/admin/dashboard', { signal })).dashboard;
}

export const listAdminUsers = (params, { signal } = {}) => apiRequest(`/admin/users${query(params)}`, { signal });
export async function getAdminUser(id, { signal } = {}) {
  return (await apiRequest(`/admin/users/${encodeURIComponent(id)}`, { signal })).user;
}
// action: 'suspend' | 'reactivate'
export async function setUserStatus(id, action, reason) {
  return (await apiRequest(`/admin/users/${id}/${action}`, { method: 'POST', body: { reason } })).user;
}

export const listAdminListings = (params, { signal } = {}) => apiRequest(`/admin/listings${query(params)}`, { signal });
export const listAdminBookings = (params, { signal } = {}) => apiRequest(`/admin/bookings${query(params)}`, { signal });
export const listAdminPayments = (params, { signal } = {}) => apiRequest(`/admin/payments${query(params)}`, { signal });
export const listAuditLogs = (params, { signal } = {}) => apiRequest(`/admin/audit-logs${query(params)}`, { signal });

export const listAdminReports = (params, { signal } = {}) => apiRequest(`/admin/reports${query(params)}`, { signal });
export async function getAdminReport(id, { signal } = {}) {
  return (await apiRequest(`/admin/reports/${encodeURIComponent(id)}`, { signal })).report;
}
export async function updateAdminReport(id, status, note) {
  return (await apiRequest(`/admin/reports/${id}/status`, { method: 'POST', body: { status, note } })).report;
}

export async function getAdminListing(id, { signal } = {}) {
  return (await apiRequest(`/admin/listings/${encodeURIComponent(id)}`, { signal })).listing;
}
// decision: 'approve' | 'reject' | 'restore'
export async function moderateListing(id, decision, reason) {
  return (await apiRequest(`/admin/listings/${id}/moderation`, { method: 'POST', body: { decision, reason } })).listing;
}
