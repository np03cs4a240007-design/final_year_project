import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { FieldMessages, fieldDescription, inputClass } from './TextField.jsx';

// Password input with a show/hide toggle (keyboard accessible, state announced).
export default function PasswordField({ id, label, hint, error, className = '', labelAside, ...inputProps }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="block text-sm font-medium text-ink">{label}</label>
        {labelAside}
      </div>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={fieldDescription(id, { hint: !error && hint, error })}
          className={`${inputClass} pr-12 ${error ? 'border-danger' : 'border-line'}`}
          {...inputProps}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-controls={id}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="absolute bottom-0 right-1 top-1 grid w-10 place-items-center rounded-control text-sage transition-colors hover:text-ink"
        >
          {visible ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
        </button>
      </div>
      <FieldMessages id={id} hint={hint} error={error} />
    </div>
  );
}
