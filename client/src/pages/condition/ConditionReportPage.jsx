// Record (or correct) your condition report for one stage of a booking: before pickup or
// after return. The server decides whether the stage is open and stamps the time; the page
// previews photos, shows upload progress, and keeps everything entered if an upload fails.
import { useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getBooking } from '../../api/bookings.js';
import { addConditionAmendment, getConditionReports, submitConditionReport } from '../../api/condition.js';
import FormMessage from '../../components/FormMessage.jsx';
import ConditionReportCard from '../../components/condition/ConditionReportCard.jsx';
import { inputClass } from '../../components/form/TextField.jsx';
import PhotoPicker from '../../components/owner/PhotoPicker.jsx';
import { useAsync } from '../../hooks/useAsync.js';
import { GRADES, STAGE_PHRASES, STAGE_TITLES, preparePhoto } from '../../utils/condition.js';

const MAX_REPORT_PHOTOS = 8;

function Progress({ value, label }) {
  const percent = Math.round(value * 100);
  return (
    <div className="mt-3">
      <div className="flex justify-between text-xs text-sage"><span>{label}</span><span className="tabular-nums">{percent}%</span></div>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-1 h-2 overflow-hidden rounded bg-forest-tint">
        <div className="h-full bg-forest transition-[width]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

// Field-level messages from an ApiError, keyed by field name.
function fieldErrors(error) {
  return Object.fromEntries((error?.details ?? []).filter((d) => d.field).map((d) => [d.field, d.message]));
}

// Shared upload state: preparing photos, sending with progress, errors with retry.
function useUpload() {
  const [phase, setPhase] = useState('idle'); // idle | preparing | uploading
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  async function run(send) {
    setError(null);
    setProgress(0);
    try {
      setPhase('preparing');
      const result = await send({ onPrepared: () => setPhase('uploading'), onProgress: setProgress });
      return result;
    } catch (requestError) {
      setError(requestError);
      return null;
    } finally {
      setPhase('idle');
    }
  }
  return { phase, progress, error, setError, run, busy: phase !== 'idle' };
}

function ReportForm({ bookingId, stage, onSaved }) {
  const ids = { notes: useId(), grade: useId() };
  const [grade, setGrade] = useState('');
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState([]);
  const [problems, setProblems] = useState([]);
  const [local, setLocal] = useState({});
  const upload = useUpload();
  const server = fieldErrors(upload.error);
  const errors = { ...server, ...local };

  async function handleSubmit(event) {
    event?.preventDefault();
    const found = {};
    if (!grade) found.conditionGrade = 'Choose the overall condition.';
    if (notes.trim().length < 10) found.notes = 'Describe the condition in at least 10 characters: visible marks, missing parts, whether it works.';
    if (photos.length === 0) found.photos = 'Add at least one photo of the equipment.';
    setLocal(found);
    if (Object.keys(found).length > 0) return;

    const report = await upload.run(async ({ onPrepared, onProgress }) => {
      const prepared = await Promise.all(photos.map(preparePhoto));
      onPrepared();
      return submitConditionReport(bookingId, { stage, conditionGrade: grade, notes: notes.trim(), photos: prepared }, { onProgress });
    });
    if (report) onSaved(report, 'submitted');
  }

  const alreadyRecorded = upload.error?.code === 'CONDITION_REPORT_EXISTS';

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <fieldset aria-describedby={errors.conditionGrade ? `${ids.grade}-error` : undefined}>
        <legend className="text-sm font-medium">Overall condition</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {GRADES.map((option) => (
            <label key={option.value} className={`flex cursor-pointer gap-2 rounded border px-3 py-2 text-sm ${grade === option.value ? 'border-forest bg-forest-tint' : 'border-line bg-surface'}`}>
              <input type="radio" name="grade" value={option.value} checked={grade === option.value} onChange={() => setGrade(option.value)}
                disabled={upload.busy} className="mt-1 accent-forest" />
              <span><span className="font-medium">{option.label}</span><span className="block text-xs text-sage">{option.help}</span></span>
            </label>
          ))}
        </div>
        {errors.conditionGrade && <p id={`${ids.grade}-error`} className="mt-1 text-sm text-danger">{errors.conditionGrade}</p>}
      </fieldset>

      <div>
        <label htmlFor={ids.notes} className="block text-sm font-medium">What you see</label>
        <textarea id={ids.notes} rows={5} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={upload.busy}
          placeholder="e.g. Two batteries and charger included. Small scuff on the left side. Powers on and runs normally."
          aria-invalid={errors.notes ? 'true' : undefined} aria-describedby={`${ids.notes}-hint${errors.notes ? ` ${ids.notes}-error` : ''}`}
          className={`${inputClass} ${errors.notes ? 'border-danger' : 'border-line'} text-sm`} />
        <p id={`${ids.notes}-hint`} className="mt-1 text-xs text-sage">Marks, missing parts, whether it works. {notes.length}/2000</p>
        {errors.notes && <p id={`${ids.notes}-error`} className="mt-1 text-sm text-danger">{errors.notes}</p>}
      </div>

      <div>
        <p className="text-sm font-medium">Photos</p>
        <p className="mb-2 text-xs text-sage">
          Show every side, any marks, and accessories. Photos are made upright, resized to at most 2560 px, and location data is removed before
          upload. Only the renter, the owner and administrators can see them.
        </p>
        <PhotoPicker files={photos} onChange={setPhotos} problems={problems} onProblems={setProblems} disabled={upload.busy}
          maxPhotos={MAX_REPORT_PHOTOS} owner="a report" label="Add photos" />
        {errors.photos && <p role="alert" className="mt-1 text-sm text-danger">{errors.photos}</p>}
      </div>

      {upload.phase === 'preparing' && <p role="status" className="text-sm text-sage">Preparing photos…</p>}
      {upload.phase === 'uploading' && <Progress value={upload.progress} label="Uploading report" />}

      {upload.error && (
        <div role="alert" className="border-l-4 border-danger bg-danger-bg px-4 py-3 text-sm text-danger">
          {/* Field problems are shown next to their field; this box only says what to do. */}
          <p>{Object.keys(server).length > 0 ? 'Nothing was saved. Fix the problems marked above, then try again.' : upload.error.message}</p>
          {alreadyRecorded ? (
            <button type="button" onClick={() => onSaved(null, 'exists')} className="mt-2 font-medium text-forest underline underline-offset-2">Show my recorded report</button>
          ) : upload.error.code !== 'CONDITION_STAGE_CLOSED' && (
            <button type="button" onClick={handleSubmit} className="mt-2 font-medium text-forest underline underline-offset-2">
              Try again (everything you entered is kept)
            </button>
          )}
        </div>
      )}

      <button type="submit" disabled={upload.busy} className="rounded bg-forest px-5 py-2 font-medium text-on-primary hover:bg-forest-dark disabled:opacity-50">
        {upload.busy ? 'Saving…' : `Submit ${STAGE_PHRASES[stage]} report`}
      </button>
      <p className="text-xs text-sage">A submitted report cannot be edited or deleted. You can add a correction afterwards; the original stays visible.</p>
    </form>
  );
}

function AmendmentForm({ bookingId, report, onSaved }) {
  const noteId = useId();
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState([]);
  const [problems, setProblems] = useState([]);
  const [localError, setLocalError] = useState(null);
  const upload = useUpload();

  async function handleSubmit(event) {
    event?.preventDefault();
    if (note.trim().length < 5) return setLocalError('Explain the correction in at least 5 characters.');
    setLocalError(null);
    const updated = await upload.run(async ({ onPrepared, onProgress }) => {
      const prepared = await Promise.all(photos.map(preparePhoto));
      onPrepared();
      return addConditionAmendment(bookingId, report.id, { note: note.trim(), photos: prepared }, { onProgress });
    });
    if (updated) {
      setNote('');
      setPhotos([]);
      onSaved(updated, 'amended');
    }
    return undefined;
  }

  const error = localError ?? fieldErrors(upload.error).note;
  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3 border-t border-line pt-4">
      <h2 className="font-semibold">Add a correction</h2>
      <p className="text-xs text-sage">Your original report stays exactly as submitted. The correction is added below it with its own time.</p>
      <div>
        <label htmlFor={noteId} className="block text-sm font-medium">Correction</label>
        <textarea id={noteId} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} disabled={upload.busy}
          aria-invalid={error ? 'true' : undefined} aria-describedby={error ? `${noteId}-error` : undefined}
          className={`${inputClass} ${error ? 'border-danger' : 'border-line'} text-sm`} />
        {error && <p id={`${noteId}-error`} className="mt-1 text-sm text-danger">{error}</p>}
      </div>
      <PhotoPicker files={photos} onChange={setPhotos} problems={problems} onProblems={setProblems} disabled={upload.busy}
        maxPhotos={MAX_REPORT_PHOTOS} owner="a correction" label="Add photos (optional)" />
      {upload.phase === 'uploading' && <Progress value={upload.progress} label="Uploading correction" />}
      {upload.error && !fieldErrors(upload.error).note && (
        <div role="alert" className="border-l-4 border-danger bg-danger-bg px-4 py-3 text-sm text-danger">
          <p>{upload.error.message}</p>
          <button type="button" onClick={handleSubmit} className="mt-2 font-medium text-forest underline underline-offset-2">Try again</button>
        </div>
      )}
      <button type="submit" disabled={upload.busy} className="rounded border border-forest px-4 py-2 font-medium text-forest hover:bg-forest-tint disabled:opacity-50">
        {upload.busy ? 'Saving…' : 'Add correction'}
      </button>
    </form>
  );
}

function NextStep({ booking, stage, role }) {
  if (stage === 'pickup' && booking.status === 'approved') {
    return role === 'renter'
      ? <Link to={`/bookings/${booking.id}/handover`} className="rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark">Next: show pickup code</Link>
      : <Link to={`/scan?booking=${booking.id}`} className="rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark">Next: scan pickup code</Link>;
  }
  if (stage === 'return' && booking.status === 'active') {
    return role === 'renter'
      ? <Link to={`/bookings/${booking.id}/handover`} className="rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark">Next: show return code</Link>
      : <Link to={`/scan?booking=${booking.id}`} className="rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark">Next: scan return code</Link>;
  }
  return null;
}

export default function ConditionReportPage() {
  const { id, stage } = useParams();
  const validStage = stage === 'pickup' || stage === 'return';
  const bookingState = useAsync((signal) => getBooking(id, { signal }), [id]);
  const conditionState = useAsync((signal) => getConditionReports(id, { signal }), [id]);
  const [message, setMessage] = useState(null);
  const booking = bookingState.data;
  const condition = conditionState.data;

  if (!validStage) return <p role="alert">Unknown report type. <Link to={`/bookings/${id}`} className="underline">Back to booking</Link></p>;
  if ((bookingState.status === 'loading' && !booking) || (conditionState.status === 'loading' && !condition)) {
    return <p role="status" className="text-sage">Loading…</p>;
  }
  const loadError = bookingState.error ?? conditionState.error;
  if (loadError && (!booking || !condition)) {
    return (
      <section role="alert" className="max-w-xl">
        <h1 className="text-xl font-semibold">{loadError.status === 404 ? 'Booking not found' : 'This page could not be loaded'}</h1>
        <p className="mt-2 text-sage">{loadError.message}</p>
        <button type="button" onClick={() => { bookingState.reload(); conditionState.reload(); }} className="mt-3 text-sm font-medium text-forest underline underline-offset-4">Try again</button>
      </section>
    );
  }

  const role = condition.viewerRole;
  const state = condition.stages[stage];
  const mine = role === 'renter' || role === 'owner' ? state.reports[role] : null;

  function handleSaved(_report, how) {
    conditionState.reload();
    bookingState.reload();
    setMessage(how === 'exists' ? null : {
      tone: 'success',
      text: how === 'amended' ? 'Correction added. The original report is unchanged.' : `Your ${STAGE_PHRASES[stage]} report is recorded.`,
    });
  }

  return (
    <div className="mx-auto max-w-2xl">
      <Link to={`/bookings/${id}`} className="text-sm text-sage hover:text-ink">← Back to booking</Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">Condition {STAGE_PHRASES[stage]}</h1>
      <p className="text-sm text-sage">{booking.equipment.title} · <span className="font-mono">{booking.reference}</span></p>
      <p className="mt-3 border-l-2 border-line pl-2 text-xs text-sage">{condition.disclaimer}</p>

      <div className="mt-4"><FormMessage tone={message?.tone}>{message?.text}</FormMessage></div>

      <div className="mt-6 space-y-6">
        {mine ? (
          <>
            <section aria-labelledby="mine-heading" className="rounded border border-line bg-surface p-4">
              <h2 id="mine-heading" className="mb-2 font-semibold">Your {STAGE_TITLES[stage].toLowerCase()} report</h2>
              <ConditionReportCard report={mine} stage={stage} />
            </section>
            {state.canAmend
              ? <AmendmentForm bookingId={booking.id} report={mine} onSaved={handleSaved} />
              : <p className="text-sm text-sage">Corrections can no longer be added: {state.window.reason ?? 'the reporting window has closed.'}</p>}
          </>
        ) : state.canSubmit ? (
          <ReportForm bookingId={booking.id} stage={stage} onSaved={handleSaved} />
        ) : (
          <p role="status" className="border-l-4 border-line bg-surface px-4 py-3 text-sm">
            {role === 'admin' ? 'Administrators can read condition reports but do not submit them.' : state.window.reason}
          </p>
        )}
        {mine && <div className="flex flex-wrap gap-2"><NextStep booking={booking} stage={stage} role={role} /></div>}
      </div>
    </div>
  );
}
