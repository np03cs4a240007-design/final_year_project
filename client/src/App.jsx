import { Route, Routes } from 'react-router-dom';
import { RedirectIfAuthenticated, RequireAuth } from './components/RouteGuards.jsx';
import AppLayout from './layouts/AppLayout.jsx';
import AuthLayout from './layouts/AuthLayout.jsx';
import ForgotPasswordPage from './pages/ForgotPasswordPage.jsx';
import EquipmentDetailPage from './pages/EquipmentDetailPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import LandingPage from './pages/LandingPage.jsx';
import MarketplacePage from './pages/MarketplacePage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import SystemStatusPage from './pages/SystemStatusPage.jsx';
import AdminLayout from './layouts/AdminLayout.jsx';
import OwnerLayout from './layouts/OwnerLayout.jsx';
import MyReportsPage from './pages/MyReportsPage.jsx';
import AdminAuditLogPage from './pages/admin/AdminAuditLogPage.jsx';
import AdminBookingsPage from './pages/admin/AdminBookingsPage.jsx';
import AdminDashboardPage from './pages/admin/AdminDashboardPage.jsx';
import AdminDisputesPage from './pages/admin/AdminDisputesPage.jsx';
import AdminListingDetailPage from './pages/admin/AdminListingDetailPage.jsx';
import AdminListingsPage from './pages/admin/AdminListingsPage.jsx';
import AdminPaymentsPage from './pages/admin/AdminPaymentsPage.jsx';
import AdminReportDetailPage from './pages/admin/AdminReportDetailPage.jsx';
import AdminReportsPage from './pages/admin/AdminReportsPage.jsx';
import AdminUserDetailPage from './pages/admin/AdminUserDetailPage.jsx';
import AdminUsersPage from './pages/admin/AdminUsersPage.jsx';
import ReviewModerationPage from './pages/admin/ReviewModerationPage.jsx';
import BookingDetailPage from './pages/bookings/BookingDetailPage.jsx';
import MyRentalsPage from './pages/bookings/MyRentalsPage.jsx';
import ConditionReportPage from './pages/condition/ConditionReportPage.jsx';
import HandoverCodePage from './pages/handover/HandoverCodePage.jsx';
import ScanPage from './pages/handover/ScanPage.jsx';
import ListingFormPage from './pages/owner/ListingFormPage.jsx';
import OwnerBookingsPage from './pages/owner/OwnerBookingsPage.jsx';
import OwnerAvailabilityPage from './pages/owner/OwnerAvailabilityPage.jsx';
import OwnerDashboardPage from './pages/owner/OwnerDashboardPage.jsx';
import OwnerOverviewPage from './pages/owner/OwnerOverviewPage.jsx';
import OwnerPaymentsPage from './pages/owner/OwnerPaymentsPage.jsx';

export default function App() {
  return (
    <Routes>
      {/* Public landing page: its own header and footer. Signed-in people are sent to Explore. */}
      <Route index element={<LandingPage />} />

      {/* Sign-in, registration and password help: a focused layout without app navigation. */}
      <Route element={<AuthLayout />}>
        <Route element={<RedirectIfAuthenticated />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
        </Route>
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
      </Route>

      <Route element={<AppLayout />}>
        <Route path="explore" element={<MarketplacePage />} />
        {/* The same marketplace, shown as a map. */}
        <Route path="map" element={<MarketplacePage />} />
        <Route path="equipment/:id" element={<EquipmentDetailPage />} />
        <Route path="status" element={<SystemStatusPage />} />

        <Route element={<RequireAuth />}>
          <Route path="profile" element={<ProfilePage />} />
          {/* The API decides who may see a booking (renter, listing owner or admin). */}
          <Route path="bookings/:id" element={<BookingDetailPage />} />
          {/* Renter or owner records the condition before pickup / after return. */}
          <Route path="bookings/:id/condition/:stage" element={<ConditionReportPage />} />
        </Route>

        <Route element={<RequireAuth roles={['renter']} />}>
          <Route path="rentals" element={<MyRentalsPage />} />
          {/* The renter's QR code for the booking's next handover step. */}
          <Route path="bookings/:id/handover" element={<HandoverCodePage />} />
        </Route>

        <Route element={<RequireAuth roles={['owner']} />}>
          <Route element={<OwnerLayout />}>
            <Route path="owner" element={<OwnerOverviewPage />} />
            <Route path="owner/listings" element={<OwnerDashboardPage />} />
            <Route path="owner/bookings" element={<OwnerBookingsPage />} />
            <Route path="owner/availability" element={<OwnerAvailabilityPage />} />
            <Route path="owner/payments" element={<OwnerPaymentsPage />} />
            {/* QR links open /scan#t=…; the code stays in the fragment through the login redirect. */}
            <Route path="scan" element={<ScanPage />} />
            <Route path="owner/listings/new" element={<ListingFormPage />} />
            <Route path="owner/listings/:id/edit" element={<ListingFormPage />} />
          </Route>
        </Route>

        {/* Signed-in renters and owners: their own problem reports. */}
        <Route element={<RequireAuth roles={['renter', 'owner']} />}>
          <Route path="reports" element={<MyReportsPage />} />
        </Route>

        {/* Administrative area. The server checks the admin role on every /api/admin request. */}
        <Route element={<RequireAuth roles={['admin']} />}>
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<AdminDashboardPage />} />
            <Route path="users" element={<AdminUsersPage />} />
            <Route path="users/:id" element={<AdminUserDetailPage />} />
            <Route path="listings" element={<AdminListingsPage />} />
            <Route path="listings/:id" element={<AdminListingDetailPage />} />
            <Route path="bookings" element={<AdminBookingsPage />} />
            <Route path="payments" element={<AdminPaymentsPage />} />
            <Route path="disputes" element={<AdminDisputesPage />} />
            <Route path="reports" element={<AdminReportsPage />} />
            <Route path="reports/:id" element={<AdminReportDetailPage />} />
            <Route path="reviews" element={<ReviewModerationPage />} />
            <Route path="audit" element={<AdminAuditLogPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
