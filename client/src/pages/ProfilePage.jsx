// The signed-in user's own account page: edit profile details and change password.
import { ChevronRight, LogOut } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLogout } from '../hooks/useLogout.js';
import { ThemeSettings } from '../components/ui/ThemeControls.jsx';
import { accountLinksFor } from '../layouts/navigation.js';
import { useRef, useState } from 'react';
import { changeMyPassword, updateMyProfile } from '../api/users.js';
import FormMessage from '../components/FormMessage.jsx';
import PasswordField from '../components/form/PasswordField.jsx';
import TextField from '../components/form/TextField.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { formatDateTime, formatInstantDate } from '../utils/format.js';
import { roleLabel } from '../utils/roles.js';
import {
  fieldErrorsFromApi,
  focusFirstInvalid,
  hasErrors,
  validateFullName,
  validateMaxLength,
  validateNewPassword,
  validatePhone,
} from '../utils/validation.js';

const PROFILE_FIELDS = ['fullName', 'phone', 'city', 'addressLine', 'bio'];

function profileToForm(profile) {
  return Object.fromEntries(PROFILE_FIELDS.map((field) => [field, profile[field] ?? '']));
}

function validateProfile(values) {
  return {
    fullName: validateFullName(values.fullName),
    phone: validatePhone(values.phone),
    city: validateMaxLength(values.city, 80),
    addressLine: validateMaxLength(values.addressLine, 255),
    bio: validateMaxLength(values.bio, 1000),
  };
}

function ProfileForm({ user, onSaved }) {
  const formRef = useRef(null);
  const saved = profileToForm(user.profile);
  const [values, setValues] = useState(saved);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const changes = Object.fromEntries(
    PROFILE_FIELDS.filter((field) => values[field].trim() !== saved[field].trim()).map((field) => [field, values[field].trim()]),
  );
  const isDirty = Object.keys(changes).length > 0;

  function handleChange(event) {
    const { name, value } = event.target;
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => ({ ...previous, [name]: undefined }));
    setMessage(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateProfile(values);
    setErrors(nextErrors);
    if (hasErrors(nextErrors)) {
      focusFirstInvalid(formRef.current);
      return;
    }

    setSubmitting(true);
    setMessage(null);
    try {
      const updated = await updateMyProfile(changes);
      onSaved(updated);
      setValues(profileToForm(updated.profile));
      setMessage({ tone: 'success', text: `Profile saved at ${formatDateTime(new Date().toISOString())}.` });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
      setMessage({ tone: 'error', text: error.code === 'VALIDATION_ERROR' ? 'Some fields need attention.' : error.message });
      focusFirstInvalid(formRef.current);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-4" aria-labelledby="profile-heading">
      <FormMessage tone={message?.tone}>{message?.text}</FormMessage>

      <TextField id="fullName" name="fullName" label="Full name" autoComplete="name"
        value={values.fullName} onChange={handleChange} error={errors.fullName} />

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="phone" name="phone" type="tel" label="Phone number (optional)" autoComplete="tel"
          hint="Private. Not shown on your public profile."
          value={values.phone} onChange={handleChange} error={errors.phone} />
        <TextField id="city" name="city" label="City (optional)" autoComplete="address-level2"
          placeholder="e.g. Lalitpur" value={values.city} onChange={handleChange} error={errors.city} />
      </div>

      <TextField id="addressLine" name="addressLine" label="Address (optional)" autoComplete="street-address"
        hint="Private. Not shown on your public profile."
        value={values.addressLine} onChange={handleChange} error={errors.addressLine} />

      <TextField id="bio" name="bio" label="About you (optional)" multiline rows={4}
        hint="A short note about what you rent or list. Up to 1,000 characters."
        value={values.bio} onChange={handleChange} error={errors.bio} />

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!isDirty || submitting}
          className="rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? 'Saving…' : 'Save changes'}
        </button>
        {isDirty && !submitting && (
          <button type="button" onClick={() => { setValues(saved); setErrors({}); }}
            className="text-sm font-medium text-sage underline underline-offset-4 hover:text-ink">
            Discard changes
          </button>
        )}
        {!isDirty && !message && <span className="text-sm text-sage">No unsaved changes.</span>}
      </div>
    </form>
  );
}

const EMPTY_PASSWORDS = { currentPassword: '', newPassword: '', confirmPassword: '' };

function PasswordForm() {
  const formRef = useRef(null);
  const [values, setValues] = useState(EMPTY_PASSWORDS);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleChange(event) {
    const { name, value } = event.target;
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => ({ ...previous, [name]: undefined }));
    setMessage(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = {
      currentPassword: values.currentPassword ? undefined : 'Enter your current password.',
      newPassword: validateNewPassword(values.newPassword)
        ?? (values.newPassword === values.currentPassword ? 'Choose a password that is different from your current one.' : undefined),
      confirmPassword: values.confirmPassword === values.newPassword ? undefined : 'The passwords do not match.',
    };
    setErrors(nextErrors);
    if (hasErrors(nextErrors)) {
      focusFirstInvalid(formRef.current);
      return;
    }

    setSubmitting(true);
    setMessage(null);
    try {
      const text = await changeMyPassword(values);
      setValues(EMPTY_PASSWORDS);
      setMessage({ tone: 'success', text });
    } catch (error) {
      setErrors(fieldErrorsFromApi(error));
      setMessage({ tone: 'error', text: error.message });
      focusFirstInvalid(formRef.current);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-4" aria-labelledby="password-heading">
      <FormMessage tone={message?.tone}>{message?.text}</FormMessage>
      <PasswordField id="currentPassword" name="currentPassword" label="Current password" autoComplete="current-password"
        value={values.currentPassword} onChange={handleChange} error={errors.currentPassword} />
      <PasswordField id="newPassword" name="newPassword" label="New password" autoComplete="new-password"
        hint="At least 8 characters, including a letter and a number."
        value={values.newPassword} onChange={handleChange} error={errors.newPassword} />
      <PasswordField id="confirmPassword" name="confirmPassword" label="Confirm new password" autoComplete="new-password"
        value={values.confirmPassword} onChange={handleChange} error={errors.confirmPassword} />
      <button
        type="submit"
        disabled={submitting}
        className="rounded border border-forest px-4 py-2 font-medium text-forest hover:bg-forest-tint disabled:cursor-not-allowed disabled:opacity-50"
      >
        {submitting ? 'Changing password…' : 'Change password'}
      </button>
    </form>
  );
}

// On phones the account menu lives here (wide screens have it in the header).
function AccountLinks({ user }) {
  const [logout, logoutState] = useLogout();
  return (
    <nav aria-label="Account" className="lg:hidden">
      <ul className="divide-y divide-line rounded border border-line bg-surface">
        {accountLinksFor(user).filter((item) => item.to !== '/profile').map((item) => (
          <li key={item.to}>
            <Link to={item.to} className="flex min-h-12 items-center gap-3 px-3 text-sm">
              <item.icon aria-hidden="true" size={18} className="text-sage" />{item.label}
              <ChevronRight aria-hidden="true" size={16} className="ml-auto text-sage" />
            </Link>
          </li>
        ))}
        <li>
          <button type="button" onClick={logout} disabled={logoutState.busy} className="flex min-h-12 w-full items-center gap-3 px-3 text-left text-sm text-danger disabled:opacity-60">
            <LogOut aria-hidden="true" size={18} />{logoutState.busy ? 'Logging out…' : 'Log out'}
          </button>
        </li>
      </ul>
      {logoutState.error && <p role="alert" className="mt-2 text-sm text-danger">{logoutState.error}</p>}
    </nav>
  );
}

export default function ProfilePage() {
  const { user, setUser } = useAuth();

  return (
    <div className="max-w-3xl">
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Profile and settings</h1>
      <p className="mt-1 text-sm text-sage">{user.profile.fullName} · {roleLabel(user.role)}</p>

      <dl className="mt-4 grid gap-x-8 gap-y-2 border-y border-line py-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-sage">Email</dt>
          <dd className="break-all">{user.email}</dd>
        </div>
        <div>
          <dt className="text-sage">Account type</dt>
          <dd>{roleLabel(user.role)}</dd>
        </div>
        <div>
          <dt className="text-sage">Member since</dt>
          <dd>{formatInstantDate(user.createdAt)}</dd>
        </div>
      </dl>
      {user.isDemoData && (
        <p className="mt-3 border-l-4 border-warn bg-warn-bg px-4 py-2 text-sm text-warn">
          Demo account: this account was created by the development seed script.
        </p>
      )}

      <div className="mt-6"><AccountLinks user={user} /></div>

      <section className="mt-8 rounded border border-line bg-surface p-4" aria-label="Appearance">
        <ThemeSettings />
      </section>

      <section className="mt-8 grid gap-6 md:grid-cols-[14rem_1fr]">
        <div>
          <h2 id="profile-heading" className="font-semibold">Profile details</h2>
          <p className="mt-1 text-sm text-sage">Your name and city are visible to other signed-in members.</p>
        </div>
        <ProfileForm key={user.id} user={user} onSaved={setUser} />
      </section>

      <section className="mt-10 grid gap-6 border-t border-line pt-8 md:grid-cols-[14rem_1fr]">
        <div>
          <h2 id="password-heading" className="font-semibold">Password</h2>
          <p className="mt-1 text-sm text-sage">Changing it signs you out on every other device.</p>
        </div>
        <PasswordForm />
      </section>
    </div>
  );
}
