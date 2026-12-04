// Shared loading, empty and error states, so every page reports these the same way.
import { AlertTriangle, Inbox, RotateCw } from 'lucide-react';
import Button from './Button.jsx';

export function Card({ as: Component = 'div', className = '', children, ...props }) {
  return <Component className={`rounded-card border border-line bg-surface shadow-soft ${className}`} {...props}>{children}</Component>;
}

export function Skeleton({ className = '' }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-control bg-surface-raised ${className}`} />;
}

export function LoadingState({ label = 'Loading…', className = '' }) {
  return (
    <div role="status" className={`space-y-3 ${className}`}>
      <span className="sr-only">{label}</span>
      <Skeleton className="h-5 w-1/3" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, children, action, className = '' }) {
  return (
    <div className={`flex flex-col items-start gap-2 rounded-card border border-dashed border-line p-6 ${className}`}>
      <Icon aria-hidden="true" size={22} className="text-sage" />
      <p className="font-medium">{title}</p>
      {children && <div className="text-sm text-sage">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'Something went wrong.', error, onRetry, className = '' }) {
  return (
    <div role="alert" className={`flex flex-col items-start gap-2 rounded-card border border-danger/30 bg-danger-bg p-5 ${className}`}>
      <p className="flex items-center gap-2 font-medium text-danger"><AlertTriangle aria-hidden="true" size={18} />{title}</p>
      {error?.message && <p className="text-sm text-ink">{error.message}</p>}
      {onRetry && <Button variant="secondary" size="sm" icon={RotateCw} onClick={onRetry} className="mt-1">Try again</Button>}
    </div>
  );
}
