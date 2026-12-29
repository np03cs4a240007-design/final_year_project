// Lets an owner choose photos and see previews before anything is uploaded.
// Mirrors the server's rules (JPEG/PNG/WebP, 5 MB each, 8 per listing); the server
// still checks the actual file contents.
import { useEffect, useRef, useState } from 'react';

export const MAX_PHOTOS = 8;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function formatSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}

// Returns { accepted, problems } for newly chosen files.
export function checkPhotos(files, alreadyCount, { maxPhotos = MAX_PHOTOS, owner = 'a listing' } = {}) {
  const accepted = [];
  const problems = [];
  for (const file of files) {
    if (!ACCEPTED_TYPES.includes(file.type)) problems.push(`${file.name}: only JPEG, PNG or WebP photos are accepted.`);
    else if (file.size > MAX_PHOTO_BYTES) problems.push(`${file.name} is ${formatSize(file.size)}; the limit is 5 MB.`);
    else if (alreadyCount + accepted.length >= maxPhotos) problems.push(`${file.name}: ${owner} can have at most ${maxPhotos} photos.`);
    else accepted.push(file);
  }
  return { accepted, problems };
}

// `maxPhotos` and `owner` ("a listing", "a report") word the limit for where it is used.
export default function PhotoPicker({
  files, onChange, existingCount = 0, problems = [], onProblems, disabled = false, maxPhotos = MAX_PHOTOS, owner = 'a listing', label = 'Choose photos',
}) {
  const inputRef = useRef(null);
  // Object URLs are created and revoked in the same effect so they are never used after revocation.
  const [previews, setPreviews] = useState([]);
  useEffect(() => {
    const next = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
    setPreviews(next);
    return () => next.forEach((preview) => URL.revokeObjectURL(preview.url));
  }, [files]);

  const remaining = maxPhotos - existingCount - files.length;

  function handleSelect(event) {
    const { accepted, problems: found } = checkPhotos([...event.target.files], existingCount + files.length, { maxPhotos, owner });
    onChange([...files, ...accepted]);
    onProblems(found);
    event.target.value = '';
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || remaining <= 0}
          className="rounded border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-forest-tint disabled:cursor-not-allowed disabled:opacity-50"
        >
          {label}
        </button>
        <span className="text-xs text-sage">
          JPEG, PNG or WebP, up to 5 MB each. {remaining > 0 ? `${remaining} more allowed.` : 'Photo limit reached.'}
        </span>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_TYPES.join(',')}
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={handleSelect}
        />
      </div>

      {problems.length > 0 && (
        <ul role="alert" className="mt-2 space-y-1 text-sm text-danger">
          {problems.map((problem) => <li key={problem}>{problem}</li>)}
        </ul>
      )}

      {previews.length > 0 && (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Photos ready to upload">
          {previews.map(({ file, url }, index) => (
            <li key={url} className="text-xs">
              <div className="aspect-[4/3] overflow-hidden border border-line bg-forest-tint">
                <img src={url} alt={`Preview of ${file.name}`} className="h-full w-full object-cover" />
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="truncate text-sage" title={file.name}>{formatSize(file.size)}</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(files.filter((_, i) => i !== index))}
                  className="font-medium text-danger hover:underline disabled:opacity-50"
                >
                  Remove<span className="sr-only"> {file.name}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
