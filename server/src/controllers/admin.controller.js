import {
  dashboardStats, getListingForAdmin, getUserForAdmin, listAuditLogs, listBookings, listListings, listPaymentRecords, listUsers,
  moderateListing, setAccountStatus,
} from '../services/admin.service.js';
import { getReportForAdmin, listReports, updateReport } from '../services/report.service.js';
import { parseId } from '../utils/params.js';

const userId = (req) => parseId(req.params.id, 'This user does not exist.');
const reportId = (req) => parseId(req.params.id, 'This report does not exist.');

export async function dashboard(req, res) { res.json({ dashboard: await dashboardStats() }); }
export async function users(req, res) { res.json(await listUsers(req.validatedQuery)); }
export async function user(req, res) { res.json({ user: await getUserForAdmin(req.user, userId(req)) }); }
export async function suspend(req, res) { res.json({ user: await setAccountStatus(req.user, userId(req), 'suspended', req.body) }); }
export async function reactivate(req, res) { res.json({ user: await setAccountStatus(req.user, userId(req), 'active', req.body) }); }
export async function listings(req, res) { res.json(await listListings(req.validatedQuery)); }
export async function listing(req, res) { res.json({ listing: await getListingForAdmin(parseId(req.params.id, 'This listing does not exist.')) }); }
export async function moderate(req, res) {
  res.json({ listing: await moderateListing(req.user, parseId(req.params.id, 'This listing does not exist.'), req.body) });
}
export async function bookings(req, res) { res.json(await listBookings(req.validatedQuery)); }
export async function payments(req, res) { res.json(await listPaymentRecords(req.validatedQuery)); }
export async function auditLogs(req, res) { res.json(await listAuditLogs(req.validatedQuery)); }
export async function reports(req, res) { res.json(await listReports(req.validatedQuery)); }
export async function report(req, res) { res.json({ report: await getReportForAdmin(reportId(req)) }); }
export async function updateReportStatus(req, res) { res.json({ report: await updateReport(req.user, reportId(req), req.body) }); }
