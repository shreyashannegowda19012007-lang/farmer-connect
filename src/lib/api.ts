export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001/api';

let unauthorizedHandler: (() => void) | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export function getToken(): string | null {
  return localStorage.getItem('token');
}

export function setToken(token: string) {
  localStorage.setItem('token', token);
}

export function clearToken() {
  localStorage.removeItem('token');
}

export function getRefreshToken(): string | null {
  return localStorage.getItem('refreshToken');
}

export function setRefreshToken(token: string) {
  localStorage.setItem('refreshToken', token);
}

export function clearRefreshToken() {
  localStorage.removeItem('refreshToken');
}

async function performSilentRefresh(): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const storedRefresh = getRefreshToken();
      const resp = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: storedRefresh ? JSON.stringify({ refreshToken: storedRefresh }) : undefined,
      });
      if (!resp.ok) {
        return null;
      }
      const json = await resp.json();
      const newAccess: string | undefined = json?.data?.token;
      const newRefresh: string | undefined = json?.data?.refreshToken;
      if (!newAccess) {
        return null;
      }
      setToken(newAccess);
      if (newRefresh) {
        setRefreshToken(newRefresh);
      }
      return newAccess;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function logoutSession(): Promise<void> {
  const storedRefresh = getRefreshToken();
  const accessToken = getToken();
  clearToken();
  clearRefreshToken();
  try {
    await fetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: storedRefresh ? JSON.stringify({ refreshToken: storedRefresh }) : undefined,
    });
  } catch {
    // Non-fatal logout error
  }
}

interface FetchOptions extends RequestInit {
  data?: unknown;
}

export async function apiFetch<T = any>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {})
  };

  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const config: RequestInit = {
    ...options,
    credentials: 'include',
    headers
  };

  if (options.data !== undefined) {
    config.body = JSON.stringify(options.data);
  }

  let response = await fetch(url, config);

  const isAuthAttempt =
    endpoint.startsWith('/auth/login') ||
    endpoint.startsWith('/auth/register') ||
    endpoint.startsWith('/auth/otp/') ||
    endpoint.startsWith('/auth/refresh');

  if (response.status === 401 && token && !isAuthAttempt) {
    const refreshedAccess = await performSilentRefresh();
    if (refreshedAccess) {
      headers['Authorization'] = `Bearer ${refreshedAccess}`;
      response = await fetch(url, { ...config, headers });
    }
  }

  let data: any;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (
    (response.status === 401 || (response.status === 403 && data?.code === 'ACCOUNT_SUSPENDED')) &&
    token &&
    !isAuthAttempt
  ) {
    clearToken();
    clearRefreshToken();
    unauthorizedHandler?.();
  }

  if (!response.ok) {
    throw new Error(data?.message || 'An error occurred while fetching data');
  }

  return data;
}

export async function apiUpload<T = any>(
  endpoint: string,
  formData: FormData,
  method: 'POST' | 'PUT' | 'PATCH' = 'POST'
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let response = await fetch(url, {
    method,
    credentials: 'include',
    headers,
    body: formData,
  });

  if (response.status === 401 && token) {
    const refreshedAccess = await performSilentRefresh();
    if (refreshedAccess) {
      headers['Authorization'] = `Bearer ${refreshedAccess}`;
      response = await fetch(url, {
        method,
        credentials: 'include',
        headers,
        body: formData,
      });
    }
  }

  let data: any;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.status === 401 && token) {
    clearToken();
    clearRefreshToken();
    unauthorizedHandler?.();
  }

  if (!response.ok) {
    throw new Error(data?.message || 'An error occurred while uploading file');
  }

  return data;
}

export async function downloadAuthenticatedFile(endpoint: string, fallbackFilename: string): Promise<string> {
  const url = `${API_BASE_URL}${endpoint}`;
  const token = getToken();
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;

  let response = await fetch(url, { credentials: 'include', headers });
  if (response.status === 401 && token) {
    const refreshed = await performSilentRefresh();
    if (refreshed) {
      headers['Authorization'] = `Bearer ${refreshed}`;
      response = await fetch(url, { credentials: 'include', headers });
    }
  }
  if (!response.ok) {
    throw new Error(`Failed to download file (HTTP ${response.status})`);
  }

  const text = await response.text();
  const disposition = response.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || fallbackFilename;

  const blob = new Blob([text], { type: response.headers.get('Content-Type') || 'text/plain;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  return text;
}
