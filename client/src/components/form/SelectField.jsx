import { FieldMessages, fieldDescription, inputClass } from './TextField.jsx';

// options: [{ value, label }]
export default function SelectField({ id, label, hint, error, options, placeholder, className = '', ...selectProps }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={fieldDescription(id, { hint: !error && hint, error })}
        className={`${inputClass} ${error ? 'border-danger' : 'border-line'}`}
        {...selectProps}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <FieldMessages id={id} hint={hint} error={error} />
    </div>
  );
}
