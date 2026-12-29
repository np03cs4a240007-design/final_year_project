// The administrative area. Hiding these pages from other roles is only a convenience; every
// /api/admin request is checked for the administrator role on the server.
import DashboardLayout from './DashboardLayout.jsx';
import { ADMIN_SECTIONS } from './navigation.js';

export default function AdminLayout() {
  return <DashboardLayout title="Administration" sections={ADMIN_SECTIONS} />;
}
