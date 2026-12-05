// Configuration for backend API base URL
// In development, Vite proxies '/api' to 'http://localhost:8000'
// In production, VITE_API_BASE_URL can be set to the deployed backend URL
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export function getApiUrl(path) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${cleanPath}`;
}

export async function parseResponse(res) {
  let text = '';
  try {
    text = await res.text();
  } catch (err) {
    return {
      ok: false,
      status: res.status || 500,
      data: { error: { message: 'Failed to read response from server.' }, detail: 'Network read error' },
    };
  }

  let data = {};
  if (text && text.trim().length > 0) {
    try {
      data = JSON.parse(text);
    } catch (e) {
      // Server returned non-JSON text (HTML error or raw string)
      data = {
        error: { message: text.length < 200 ? text : `Server error (${res.status || 'unknown'})` },
        detail: text,
      };
    }
  } else {
    data = { error: { message: res.ok ? 'Empty response' : `Server returned empty response (${res.status})` } };
  }

  return {
    ok: res.ok,
    status: res.status,
    data,
  };
}

export function logError(...args) {
  if (import.meta.env.DEV) {
    console.error(...args);
  }
}

export function logWarn(...args) {
  if (import.meta.env.DEV) {
    console.warn(...args);
  }
}
