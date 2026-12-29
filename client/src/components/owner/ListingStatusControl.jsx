// The single next status action for a listing (Publish / Deactivate / Reactivate).
// Deactivation asks for confirmation and explains that bookings are kept.
import { useState } from 'react';
import { setEquipmentStatus } from '../../api/equipment.js';
import ConfirmDialog from '../ConfirmDialog.jsx';

export default function ListingStatusControl({ listing, imageCount, openBookingCount = 0, onChanged, size = 'md' }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function change(status) {
    setBusy(true);
    setError(null);
    try {
      const result = await setEquipmentStatus(listing.id, status);
      setConfirming(false);
      onChanged(result);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  const small = size === 'sm';
  const primary = `rounded bg-forest font-medium text-on-primary hover:bg-forest-dark disabled:cursor-not-allowed disabled:opacity-50 ${small ? 'px-3 py-1 text-sm' : 'px-4 py-2'}`;
  const secondary = `rounded border border-line font-medium text-ink hover:border-sage disabled:opacity-50 ${small ? 'px-3 py-1 text-sm' : 'px-4 py-2'}`;

  if (listing.status === 'suspended') {
    return <p className="text-sm text-sage">Suspended by an administrator. Contact support to restore it.</p>;
  }

  if (listing.status === 'active') {
    return (
      <>
        <button type="button" className={secondary} onClick={() => { setError(null); setConfirming(true); }}>
          Deactivate
        </button>
        <ConfirmDialog
          open={confirming}
          title="Deactivate this listing?"
          confirmLabel="Deactivate listing"
          busy={busy}
          error={error}
          onConfirm={() => change('inactive')}
          onCancel={() => setConfirming(false)}
        >
          <p>“{listing.title}” will be hidden from search and nobody can send new booking requests for it. You can reactivate it at any time.</p>
          {openBookingCount > 0 ? (
            <p className="font-medium text-warn">
              It has {openBookingCount} open booking{openBookingCount === 1 ? '' : 's'}. These are kept, not cancelled, and you still need to deal with them.
            </p>
          ) : (
            <p>It has no open bookings.</p>
          )}
        </ConfirmDialog>
      </>
    );
  }

  const label = listing.status === 'draft' ? 'Publish' : 'Reactivate';
  const missingPhoto = imageCount === 0;
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        className={primary}
        disabled={busy || missingPhoto}
        aria-describedby={missingPhoto ? `publish-hint-${listing.id}` : undefined}
        onClick={() => change('active')}
      >
        {busy ? 'Publishing…' : label}
      </button>
      {missingPhoto && <span id={`publish-hint-${listing.id}`} className="text-xs text-sage">Add a photo to publish.</span>}
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </div>
  );
}
