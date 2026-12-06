export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001/api';

let unauthorizedHandler: (() => void) | null = null;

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
    headers
  };

  if (options.data !== undefined) {
    config.body = JSON.stringify(options.data);
  }

  const response = await fetch(url, config);
  let data: any;

  try {
    data = await response.json();
  } catch {
    data = null;
  }

  const isAuthAttempt =
    endpoint.startsWith('/auth/login') || endpoint.startsWith('/auth/register');

  if (response.status === 401 && token && !isAuthAttempt) {
    clearToken();
    unauthorizedHandler?.();
  }

  if (!response.ok) {
    throw new Error(data?.message || 'An error occurred while fetching data');
  }

  return data;
}
