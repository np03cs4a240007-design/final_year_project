// Sign in. Uses the existing session login (POST /api/auth/login); on success the route guard
// sends the person on to the page they came from. There is no "remember me" option: sessions
// last a fixed time set on the server, and nothing here pretends otherwise.
import { LogIn } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import FormMessage from '../components/FormMessage.jsx';
import PasswordField from '../components/form/PasswordField.jsx';
import TextField from '../components/form/TextField.jsx';
import Button from '../components/ui/Button.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { AuthPanel } from '../layouts/AuthLayout.jsx';
import { fieldErrorsFromApi, focusFirstInvalid, hasErrors, validateEmail } from '../utils/validation.js';

export default function LoginPage() {
  const { login } = useAuth();
  const location = useLocation();
  const formRef = useRef(null);
  const [values, setValues] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  // Set synchronously: state only updates on the next render, so a fast double click would
  // otherwise send the request twice.
  const inFlight = useRef(false);
  const cameFromProtectedPage = Boolean(location.state?.from);

  function handleChange(event) {
    const { name, value } = event.target;
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => ({ ...previous, [name]: undefined }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    const nextErrors = {
      email: validateEmail(values.email),
      password: values.password ? undefined : 'Enter your password.',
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
      // On success the auth state changes and the route guard redirects onwards.
      await login({ email: values.email.trim(), password: values.password });
    } catch (error) {
      // Wrong details (401), suspended account (403), too many attempts (429) and network
      // failures all come with a message written for the person.
      setFormError(error.message);
      setErrors(fieldErrorsFromApi(error));
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <AuthPanel
      title={cameFromProtectedPage ? 'Log in to continue' : 'Welcome back'}
      description={cameFromProtectedPage
        ? 'That page needs an EquipShare account. Log in and we will take you there.'
        : 'Log in to rent equipment, manage your listings and follow your bookings.'}
      footer={(
        <>
          New to EquipShare?{' '}
          <Link to="/register" state={location.state} className="font-medium text-forest underline-offset-4 hover:underline">Create an account</Link>
        </>
      )}
    >
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-5">
        <FormMessage tone="error">{formError}</FormMessage>
        <TextField id="email" name="email" type="email" label="Email address" autoComplete="email" inputMode="email"
          autoCapitalize="none" spellCheck={false} enterKeyHint="next" placeholder="name@example.com"
          value={values.email} onChange={handleChange} error={errors.email} />
        <PasswordField id="password" name="password" label="Password" autoComplete="current-password" enterKeyHint="go"
          value={values.password} onChange={handleChange} error={errors.password}
          labelAside={<Link to="/forgot-password" className="text-sm font-medium text-forest underline-offset-4 hover:underline">Forgot password?</Link>} />
        <Button type="submit" size="lg" block icon={LogIn} loading={submitting} loadingText="Logging in…">Log in</Button>
      </form>
    </AuthPanel>
  );
}
