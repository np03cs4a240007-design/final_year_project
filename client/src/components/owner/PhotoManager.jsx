// Photos of a saved listing: shows stored photos, removes them (with confirmation),
// and uploads newly chosen ones. Changes take effect immediately on the server.
import { useState } from 'react';
import { deleteEquipmentPhoto, uploadEquipmentPhotos } from '../../api/equipment.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import FormMessage from '../FormMessage.jsx';
import PhotoPicker from './PhotoPicker.jsx';

export default function PhotoManager({ listingId, images, isActive, onImagesChange }) {
  const [pending, setPending] = useState([]);
  const [problems, setProblems] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState(null);

  async function handleUpload() {
    setUploading(true);
    setMessage(null);
    try {
      const updated = await uploadEquipmentPhotos(listingId, pending);
      onImagesChange(updated);
      setMessage({ tone: 'success', text: `${pending.length} photo${pending.length === 1 ? '' : 's'} uploaded.` });
      setPending([]);
    } catch (error) {
      // The chosen files stay selected so the owner can fix the problem and retry.
      setMessage({ tone: 'error', text: error.message });
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      const updated = await deleteEquipmentPhoto(listingId, removing.id);
      onImagesChange(updated);
      setRemoving(null);
      setMessage({ tone: 'success', text: 'Photo removed.' });
    } catch (error) {
      setRemoveError(error.message);
    } finally {
      setRemoveBusy(false);
    }
  }

  const isLastPublishedPhoto = isActive && images.length === 1;

  return (
    <div className="space-y-4">
      <FormMessage tone={message?.tone}>{message?.text}</FormMessage>

      {images.length === 0 ? (
        <p className="text-sm text-sage">No photos yet. Listings need at least one photo before they can be published.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Saved photos">
          {images.map((image, index) => (
            <li key={image.id} className="text-xs">
              <div className="aspect-[4/3] overflow-hidden border border-line bg-forest-tint">
                <img src={image.url} alt={image.altText ?? ''} className="h-full w-full object-cover" />
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-sage">{index === 0 ? 'Cover photo' : `Photo ${index + 1}`}</span>
                <button
                  type="button"
                  onClick={() => { setRemoveError(null); setRemoving(image); }}
                  disabled={isLastPublishedPhoto}
                  title={isLastPublishedPhoto ? 'A published listing needs at least one photo.' : undefined}
                  className="font-medium text-danger hover:underline disabled:cursor-not-allowed disabled:text-sage disabled:no-underline"
                >
                  Remove<span className="sr-only"> photo {index + 1}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <PhotoPicker
        files={pending}
        onChange={(files) => { setPending(files); setMessage(null); }}
        existingCount={images.length}
        problems={problems}
        onProblems={setProblems}
        disabled={uploading}
      />

      {pending.length > 0 && (
        <button
          type="button"
          onClick={handleUpload}
          disabled={uploading}
          className="rounded bg-forest px-4 py-2 text-sm font-medium text-on-primary hover:bg-forest-dark disabled:opacity-60"
        >
          {uploading ? 'Uploading…' : `Upload ${pending.length} photo${pending.length === 1 ? '' : 's'}`}
        </button>
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        title="Remove this photo?"
        confirmLabel="Remove photo"
        busy={removeBusy}
        error={removeError}
        onConfirm={handleRemove}
        onCancel={() => setRemoving(null)}
      >
        <p>The photo will be deleted from the listing. This cannot be undone.</p>
      </ConfirmDialog>
    </div>
  );
}
