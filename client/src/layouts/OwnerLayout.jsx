// The owner workspace: overview, listings, bookings and rentals, availability, payment records
// and QR scanning, with "List equipment" always at hand.
import { Plus } from 'lucide-react';
import DashboardLayout from './DashboardLayout.jsx';
import { OWNER_SECTIONS } from './navigation.js';

export default function OwnerLayout() {
  return <DashboardLayout title="My equipment" sections={OWNER_SECTIONS} action={{ to: '/owner/listings/new', label: 'List equipment', icon: Plus }} />;
}
