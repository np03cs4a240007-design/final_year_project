import { apiRequest } from './client.js';

// Send only the fields that changed. Empty strings clear optional fields.
export async function updateMyProfile(changes) {
  const data = await apiRequest('/users/me/profile', { method: 'PATCH', body: changes });
  return data.user;
}

export async function changeMyPassword({ currentPassword, newPassword }) {
  const data = await apiRequest('/users/me/password', { method: 'PUT', body: { currentPassword, newPassword } });
  return data.message;
}

// Interface settings saved to the account. preferences: { theme: 'light' | 'dark' | 'system' }
export async function updateMyPreferences(preferences) {
  const data = await apiRequest('/users/me/preferences', { method: 'PATCH', body: preferences });
  return data.user;
}
