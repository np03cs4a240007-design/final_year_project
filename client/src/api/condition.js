import { apiRequest, uploadRequest } from './client.js';

// Returns { bookingId, reference, bookingStatus, viewerRole, disclaimer,
//           stages: { pickup|return: { window, handoverVerifiedAt, reports: { owner, renter }, canSubmit, canAmend } } }.
export async function getConditionReports(bookingId, { signal } = {}) {
  const data = await apiRequest(`/bookings/${encodeURIComponent(bookingId)}/condition-reports`, { signal });
  return data.conditionReports;
}

// report: { stage, conditionGrade, notes, photos: File[] }. Returns the stored report.
export async function submitConditionReport(bookingId, report, { onProgress } = {}) {
  const form = new FormData();
  form.append('stage', report.stage);
  form.append('conditionGrade', report.conditionGrade);
  form.append('notes', report.notes);
  for (const photo of report.photos) form.append('photos', photo);
  const data = await uploadRequest(`/bookings/${encodeURIComponent(bookingId)}/condition-reports`, form, { onProgress });
  return data.report;
}

// A correction appended to your own report: { note, photos: File[] }.
export async function addConditionAmendment(bookingId, reportId, amendment, { onProgress } = {}) {
  const form = new FormData();
  form.append('note', amendment.note);
  for (const photo of amendment.photos) form.append('photos', photo);
  const data = await uploadRequest(`/bookings/${encodeURIComponent(bookingId)}/condition-reports/${reportId}/amendments`, form, { onProgress });
  return data.report;
}
