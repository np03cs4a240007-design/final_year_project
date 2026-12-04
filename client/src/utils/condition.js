// Labels and photo preparation for condition reports.

export const STAGE_TITLES = { pickup: 'Before pickup', return: 'After return' };
export const STAGE_PHRASES = { pickup: 'before pickup', return: 'after return' };
export const PARTY_LABELS = { owner: 'Owner', renter: 'Renter' };

export const GRADES = [
  { value: 'excellent', label: 'Excellent', help: 'Like new, no visible wear' },
  { value: 'good', label: 'Good', help: 'Normal wear, fully working' },
  { value: 'fair', label: 'Fair', help: 'Clear wear or small faults, still usable' },
  { value: 'damaged', label: 'Damaged', help: 'Visible damage or a fault' },
  { value: 'unusable', label: 'Unusable', help: 'Does not work or is unsafe' },
];
export const GRADE_LABELS = Object.fromEntries(GRADES.map((g) => [g.value, g.label]));

const MAX_SIDE = 2560;

// Turns a phone photo into an upright JPEG of at most 2560 px per side, which also leaves
// out its metadata (EXIF location, device). Falls back to the original file if the browser
// cannot decode it here; the server checks and cleans every file again either way.
export async function preparePhoto(file) {
  if (typeof createImageBitmap !== 'function') return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

// '−12' minutes -> '12 min before the pickup was verified'
export function timingNote(report, stage) {
  const minutes = report.minutesFromHandover;
  if (minutes === null || minutes === undefined) {
    return stage === 'pickup' ? 'Recorded before the pickup was verified' : 'Recorded while the item was still out';
  }
  const step = stage === 'pickup' ? 'pickup' : 'return';
  const amount = Math.abs(minutes);
  const words = amount < 1 ? 'less than a minute' : amount < 120 ? `${amount} min` : `${Math.round(amount / 60)} h`;
  return `${words} ${report.recordedBeforeHandover ? 'before' : 'after'} the ${step} was verified`;
}
