// The design system's button: one place for sizes, variants, focus, disabled and loading
// states. Renders a <Link> when given `to`, otherwise a <button>.
import { Link } from 'react-router-dom';
import Spinner from './Spinner.jsx';

const VARIANTS = {
  primary: 'bg-forest text-on-primary shadow-soft hover:bg-forest-dark',
  secondary: 'border border-line bg-surface text-ink shadow-soft hover:border-sage hover:bg-surface-raised',
  ghost: 'text-ink hover:bg-surface-raised',
  danger: 'bg-danger text-white shadow-soft hover:opacity-90',
};
const SIZES = {
  sm: 'h-control-sm gap-1.5 px-3 text-sm',
  md: 'h-control gap-2 px-4 text-sm',
  lg: 'h-control-lg gap-2 px-5 text-base',
};

export function buttonClass({ variant = 'primary', size = 'md', block = false, className = '' } = {}) {
  return `inline-flex select-none items-center justify-center rounded-field font-medium transition-colors
    disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${SIZES[size]} ${block ? 'w-full' : ''} ${className}`.replace(/\s+/g, ' ');
}

export default function Button({ to, variant, size, block, loading = false, loadingText, icon: Icon, children, className, type = 'button', disabled, ...props }) {
  const classes = buttonClass({ variant, size, block, className });
  const content = (
    <>
      {loading ? <Spinner size={size === 'lg' ? 18 : 16} /> : Icon && <Icon aria-hidden="true" size={size === 'sm' ? 16 : 18} />}
      <span>{loading && loadingText ? loadingText : children}</span>
    </>
  );
  if (to) return <Link to={to} className={classes} {...props}>{content}</Link>;
  return (
    <button type={type} className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {content}
    </button>
  );
}
