import { Loader2 } from 'lucide-react';

// A small activity indicator for buttons and inline loading. Decorative: the surrounding text
// ("Signing in…") or aria-busy says what is happening.
export default function Spinner({ size = 16, className = '' }) {
  return <Loader2 aria-hidden="true" size={size} className={`animate-spin ${className}`} />;
}
