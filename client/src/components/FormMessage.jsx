// Form-level outcome message. Errors interrupt screen readers (role=alert);
// success messages are announced politely (role=status).
import { AlertCircle, CheckCircle2 } from 'lucide-react';

const tones = {
  error: { className: 'border-danger/30 bg-danger-bg text-danger', icon: AlertCircle },
  success: { className: 'border-forest/30 bg-forest-tint text-forest', icon: CheckCircle2 },
};

export default function FormMessage({ tone = 'error', children }) {
  if (!children) return null;
  const { className, icon: Icon } = tones[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2.5 rounded-field border px-3.5 py-3 text-sm ${className}`}>
      <Icon aria-hidden="true" size={18} className="mt-px shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
