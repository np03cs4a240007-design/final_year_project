// Single place for talking to the EquipShare API.
// Pages and hooks call small functions in src/api/*, never fetch() directly.
//
// Authentication uses an HttpOnly session cookie that JavaScript cannot read.
// The CSRF token is kept only in memory (never localStorage) and is sent as
// X-CSRF-Token on every state-changing request.
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api';
const SAFE_METHODS = new Set(['GET', 'HEAD']);

let csrfToken = null;
let onUnauthorized = null;

export function setCsrfToken(token) {
  csrfToken = token ?? null;
}

// Called when a request made while signed in comes back 401 (session expired or revoked).
export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

export class ApiError extends Error {
  constructor(message, { status, code, details, data } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    // The parsed response body, if any (some error responses still carry useful data).
    this.data = data;
  }
}

export async function apiRequest(path, { method = 'GET', body, signal } = {}) {
  // FormData (file uploads) is sent as-is so the browser sets the multipart boundary.
  const isFormData = body instanceof FormData;
  const headers = {};
  if (body !== undefined && !isFormData) headers['Content-Type'] = 'application/json';
  if (!SAFE_METHODS.has(method) && csrfToken) headers['X-CSRF-Token'] = csrfToken;

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      credentials: 'include',
      headers,
      body: body === undefined || isFormData ? body : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Could not reach the EquipShare server. Check your connection and try again.', {
      status: 0,
      code: 'NETWORK_ERROR',
    });
  }

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    // Auth endpoints report 401 themselves (e.g. wrong password); elsewhere it means the session ended.
    if (response.status === 401 && !path.startsWith('/auth/') && onUnauthorized) onUnauthorized();

    const message = data?.error?.message
      ?? (isJson
        ? `The request failed (HTTP ${response.status}).`
        : `The API did not respond properly (HTTP ${response.status}). The backend may not be running.`);
    throw new ApiError(message, {
      status: response.status,
      code: data?.error?.code ?? (isJson ? 'HTTP_ERROR' : 'BAD_GATEWAY'),
      details: data?.error?.details,
      data,
    });
  }

  return data;
}

// Multipart POST with upload progress (fetch cannot report it). Same errors as apiRequest.
// onProgress(fraction 0..1) is called as the body is sent.
export function uploadRequest(path, formData, { onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE_URL}${path}`);
    xhr.withCredentials = true;
    if (csrfToken) xhr.setRequestHeader('X-CSRF-Token', csrfToken);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new ApiError('The upload did not reach the EquipShare server. Check your connection and try again.', {
      status: 0, code: 'NETWORK_ERROR',
    }));
    xhr.onload = () => {
      const isJson = xhr.getResponseHeader('content-type')?.includes('application/json');
      let data = null;
      try { data = isJson ? JSON.parse(xhr.responseText) : null; } catch { data = null; }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      if (xhr.status === 401 && onUnauthorized) onUnauthorized();
      return reject(new ApiError(data?.error?.message ?? `The upload failed (HTTP ${xhr.status}).`, {
        status: xhr.status, code: data?.error?.code ?? 'HTTP_ERROR', details: data?.error?.details, data,
      }));
    };
    xhr.send(formData);
  });
}
