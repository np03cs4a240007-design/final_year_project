// One submitted condition report: who, when (server time), grade, notes, photos and any
// appended corrections. Photos load from the authorised API endpoint, never a public URL.
import { formatDateTime } from '../../utils/format.js';
import { GRADE_LABELS, PARTY_LABELS, timingNote } from '../../utils/condition.js';

const GRADE_TONE = {
  excellent: 'border-forest text-forest', good: 'border-forest text-forest', fair: 'border-line text-ink',
  damaged: 'border-warn text-warn', unusable: 'border-danger text-danger',
};

function PhotoGrid({ photos, label }) {
  if (photos.length === 0) return null;
  return (
    <ul className="mt-2 grid grid-cols-3 gap-2" aria-label={label}>
      {photos.map((photo, index) => (
        <li key={photo.id}>
          <a href={photo.url} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden border border-line bg-forest-tint"
            title={`Photo ${index + 1}, ${photo.width}×${photo.height}. SHA-256 ${photo.sha256}`}>
            <img src={photo.url} alt={`${label}: photo ${index + 1} of ${photos.length}`} loading="lazy" className="h-full w-full object-cover" />
          </a>
        </li>
      ))}
    </ul>
  );
}

export default function ConditionReportCard({ report, stage }) {
  const who = `${report.submittedBy.fullName} (${PARTY_LABELS[report.submittedBy.role].toLowerCase()})`;
  return (
    <article className="text-sm" aria-label={`${PARTY_LABELS[report.submittedBy.role]}'s report`}>
      <p>
        <span className={`inline-block border px-1.5 text-xs font-medium uppercase tracking-wide ${GRADE_TONE[report.conditionGrade]}`}>
          {GRADE_LABELS[report.conditionGrade]}
        </span>
      </p>
      <p className="mt-1 text-xs text-sage">
        By {who} · {formatDateTime(report.submittedAt)}
        <br />{timingNote(report, stage)}
      </p>
      <p className="mt-2 whitespace-pre-line">{report.notes}</p>
      <PhotoGrid photos={report.photos} label={`${PARTY_LABELS[report.submittedBy.role]}'s ${stage === 'pickup' ? 'before-pickup' : 'after-return'} photos`} />
      {report.amendments.length > 0 && (
        <ol className="mt-3 space-y-2 border-l-2 border-line pl-3">
          {report.amendments.map((amendment) => (
            <li key={amendment.id}>
              <p className="text-xs text-sage">Correction added {formatDateTime(amendment.addedAt)} · the original above is unchanged</p>
              <p className="whitespace-pre-line">{amendment.note}</p>
              <PhotoGrid photos={amendment.photos} label="Correction photos" />
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}
