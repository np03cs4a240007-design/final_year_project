import { apiRequest, setCsrfToken } from './client.js';

export async function register(details) {
  const data = await apiRequest('/auth/register', { method: 'POST', body: details });
  setCsrfToken(data.csrfToken);
  return data.user;
}

export async function login(credentials) {
  const data = await apiRequest('/auth/login', { method: 'POST', body: credentials });
  setCsrfToken(data.csrfToken);
  return data.user;
}

export async function logout() {
  await apiRequest('/auth/logout', { method: 'POST' });
  setCsrfToken(null);
}

// Returns the signed-in user, or null when nobody is signed in.
export async function getCurrentUser({ signal } = {}) {
  try {
    const data = await apiRequest('/auth/me', { signal });
    setCsrfToken(data.csrfToken);
    return data.user;
  } catch (error) {
    if (error.status === 401) {
      setCsrfToken(null);
      return null;
    }
    throw error;
  }
}
