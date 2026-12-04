import { apiRequest } from './client.js';

export function getHealth({ signal } = {}) {
  return apiRequest('/health', { signal });
}
