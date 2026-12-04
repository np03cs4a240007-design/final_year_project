// Client-side checks mirror the server rules (server/src/validation/fields.js) so people
// get feedback before submitting. The server still validates everything.

export function validateEmail(value) {
  const email = value.trim();
  if (!email) return 'Enter your email address.';
  if (email.length > 255) return 'Use at most 255 characters.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address, for example name@example.com.';
  return undefined;
}

export function validateNewPassword(value) {
  if (!value) return 'Enter a password.';
  if (value.length < 8) return 'Use at least 8 characters.';
  if (new TextEncoder().encode(value).length > 72) return 'Use at most 72 characters.';
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return 'Include at least one letter and one number.';
  return undefined;
}

export function validateFullName(value) {
  const name = value.trim();
  if (name.length < 2) return 'Enter your full name.';
  if (name.length > 120) return 'Use at most 120 characters.';
  return undefined;
}

export function validatePhone(value) {
  const phone = value.trim();
  if (!phone) return undefined;
  if (!/^\+?[0-9][0-9\s-]{6,18}$/.test(phone)) return 'Enter a valid phone number, for example 9841234567.';
  return undefined;
}

export function validateMaxLength(value, max) {
  return value.trim().length > max ? `Use at most ${max} characters.` : undefined;
}

export function hasErrors(errors) {
  return Object.values(errors).some(Boolean);
}

// Turns an API VALIDATION_ERROR's details into { fieldName: message } for inline display.
export function fieldErrorsFromApi(error) {
  const fieldErrors = {};
  for (const detail of error?.details ?? []) {
    if (detail.field && !fieldErrors[detail.field]) fieldErrors[detail.field] = detail.message;
  }
  return fieldErrors;
}

// Moves keyboard focus to the first invalid field after a failed submit.
export function focusFirstInvalid(form) {
  requestAnimationFrame(() => form?.querySelector('[aria-invalid="true"]')?.focus());
}
