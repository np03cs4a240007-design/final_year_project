// Create an account (POST /api/auth/register), as a renter or an owner. Administrators are
// provisioned separately. Signing up signs the person in; the route guard then sends them on.
import { AlertCircle, Package, Search, UserPlus } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import FormMessage from '../components/FormMessage.jsx';
import PasswordField from '../components/form/PasswordField.jsx';
import TextField from '../components/form/TextField.jsx';
import Button from '../components/ui/Button.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { AuthPanel } from '../layouts/AuthLayout.jsx';
import {
  fieldErrorsFromApi,
  focusFirstInvalid,
  hasErrors,
  validateEmail,
  validateFullName,
  validateNewPassword,
} from '../utils/validation.js';

// Only renter and owner can be chosen here; administrators are provisioned separately.
const ROLE_OPTIONS = [
  { value: 'renter', title: 'Rent equipment', description: 'Find equipment near you and send booking requests to owners.', icon: Search },
  { value: 'owner', title: 'List my equipment', description: 'Offer your equipment for rent and manage booking requests.', icon: Package },
];

export default function RegisterPage() {
  const { register } = useAuth();
  const location = useLocation();
  const formRef = useRef(null);
  const [searchParams] = useSearchParams();
  // 'List equipment' links here with ?role=owner; the person can still choose the other type.
  const presetRole = ['renter', 'owner'].includes(searchParams.get('role')) ? searchParams.get('role') : '';
  const [values, setValues] = useState({ fullName: '', email: '', password: '', role: presetRole });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  // Set synchronously: state only updates on the next render, so a fast double click would
  // otherwise send the request twice.
  const inFlight = useRef(false);

  function handleChange(event) {
    const { name, value } = event.target;
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => ({ ...previous, [name]: undefined }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    const nextErrors = {
      fullName: validateFullName(values.fullName),
      email: validateEmail(values.email),
      password: validateNewPassword(values.password),
      role: values.role ? undefined : 'Choose whether you want to rent equipment or list your own.',
    };
    setErrors(nextErrors);
    if (hasErrors(nextErrors)) {
      focusFirstInvalid(formRef.current);
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      await register({ ...values, fullName: values.fullName.trim(), email: values.email.trim() });
    } catch (error) {
      // Input is kept so the person only fixes what the server rejected.
      setFormError(error.code === 'VALIDATION_ERROR' ? 'Some fields need attention.' : error.message);
      setErrors(fieldErrorsFromApi(error));
      inFlight.current = false;
      setSubmitting(false);
      focusFirstInvalid(formRef.current);
    }
  }

  return (
    <AuthPanel
      title="Create your account"
      description="Rent equipment from people nearby, or earn from equipment you already own."
      footer={(
        <>
          Already have an account?{' '}
          <Link to="/login" state={location.state} className="font-medium text-forest underline-offset-4 hover:underline">Log in</Link>
        </>
      )}
    >
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-5">
        <FormMessage tone="error">{formError}</FormMessage>

        <fieldset>
          <legend className="text-sm font-medium text-ink">What would you like to do?</legend>
          <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
            {ROLE_OPTIONS.map((option) => {
              const selected = values.role === option.value;
              return (
                <label key={option.value}
                  className={`relative flex cursor-pointer flex-col gap-1.5 rounded-field border p-3.5 pr-10 transition-colors ${
                    selected ? 'border-forest bg-forest-tint' : 'border-line bg-surface hover:border-sage'}`}>
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <option.icon aria-hidden="true" size={17} className={selected ? 'text-forest' : 'text-sage'} />{option.title}
                  </span>
                  <span className="text-xs leading-relaxed text-sage">{option.description}</span>
                  <input type="radio" name="role" value={option.value} checked={selected} onChange={handleChange}
                    aria-invalid={errors.role ? 'true' : undefined} aria-describedby={errors.role ? 'role-error' : undefined}
                    className="absolute right-3 top-3.5 h-4 w-4 accent-forest" />
                </label>
              );
            })}
          </div>
          {errors.role && <p id="role-error" className="mt-1.5 flex items-start gap-1.5 text-sm text-danger"><AlertCircle aria-hidden="true" size={15} className="mt-0.5 shrink-0" />{errors.role}</p>}
        </fieldset>

        <TextField id="fullName" name="fullName" label="Full name" autoComplete="name" enterKeyHint="next"
          value={values.fullName} onChange={handleChange} error={errors.fullName} />
        <TextField id="email" name="email" type="email" label="Email address" autoComplete="email" inputMode="email"
          autoCapitalize="none" spellCheck={false} enterKeyHint="next" placeholder="name@example.com"
          value={values.email} onChange={handleChange} error={errors.email} />
        <PasswordField id="password" name="password" label="Password" hint="At least 8 characters, including a letter and a number."
          autoComplete="new-password" enterKeyHint="go" value={values.password} onChange={handleChange} error={errors.password} />

        <Button type="submit" size="lg" block icon={UserPlus} loading={submitting} loadingText="Creating your account…">Create account</Button>
      </form>
    </AuthPanel>
  );
}
