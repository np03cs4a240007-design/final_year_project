// Developer-facing page that proves the browser can reach the API through the
// Vite proxy and that the API can reach a fully migrated MySQL database.
import { useHealthCheck } from '../hooks/useHealthCheck.js';
import { formatDateTime } from '../utils/format.js';

function StatusRow({ label, ok, value, children }) {
  return (
    <div className="grid gap-1 py-4 sm:grid-cols-[12rem_1fr] sm:gap-6">
      <dt className="text-sm text-sage">{label}</dt>
      <dd>
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`inline-block h-2 w-2 rounded-full ${ok ? 'bg-forest' : 'bg-danger'}`}
          />
          <span className={ok ? 'text-ink' : 'font-medium text-danger'}>{value}</span>
        </div>
        {children && <div className="mt-1 text-sm text-sage">{children}</div>}
      </dd>
    </div>
  );
}

function LoadingRows() {
  return (
    <div aria-hidden="true" className="divide-y divide-line">
      {[0, 1, 2].map((row) => (
        <div key={row} className="grid gap-2 py-4 sm:grid-cols-[12rem_1fr] sm:gap-6">
          <div className="h-4 w-24 animate-pulse rounded bg-line" />
          <div className="h-4 w-48 animate-pulse rounded bg-line" />
        </div>
      ))}
    </div>
  );
}

export default function SystemStatusPage() {
  const { status, data, error, retry } = useHealthCheck();
  const apiReached = Boolean(data);
  const db = data?.database;
  const dbOk = db?.status === 'ok';
  const migrationsOk = dbOk && db.migrations.pending === 0;

  return (
    <section className="max-w-3xl">
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">System status</h1>
      <p className="mt-1 text-sage">
        Development check that the frontend, API and database are connected.
      </p>

      <div className="mt-6 border-y border-line" aria-live="polite" aria-busy={status === 'loading'}>
        {status === 'loading' && !data && (
          <>
            <span className="sr-only">Checking connection…</span>
            <LoadingRows />
          </>
        )}

        {status === 'error' && !apiReached && (
          <div role="alert" className="py-4">
            <p className="font-medium text-danger">The frontend could not reach the API.</p>
            <p className="mt-1 text-sm text-sage">{error.message}</p>
            <p className="mt-1 text-sm text-sage">
              Start both servers with <code className="font-mono text-ink">npm run dev</code> from the
              project root.
            </p>
          </div>
        )}

        {apiReached && (
          <dl className="divide-y divide-line">
            <StatusRow label="API" ok value="Reachable from the browser" />
            <StatusRow
              label="Database"
              ok={dbOk}
              value={dbOk ? `Connected (${db.latencyMs} ms)` : `Unavailable (${db?.code})`}
            >
              {!dbOk && db?.hint}
            </StatusRow>
            {dbOk && (
              <StatusRow
                label="Migrations"
                ok={migrationsOk}
                value={`${db.migrations.applied} applied, ${db.migrations.pending} pending`}
              >
                {!migrationsOk && db.hint}
              </StatusRow>
            )}
            <StatusRow label="Server time" ok value={formatDateTime(data.serverTime)} />
          </dl>
        )}
      </div>

      <button
        type="button"
        onClick={retry}
        disabled={status === 'loading'}
        className="mt-4 rounded border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-forest-tint disabled:cursor-not-allowed disabled:opacity-50"
      >
        {status === 'loading' ? 'Checking…' : 'Check again'}
      </button>
    </section>
  );
}
