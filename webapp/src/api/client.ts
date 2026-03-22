const BASE = '/api/v1';

export function getToken(): string {
  return localStorage.getItem('vici_jwt') ?? '';
}

export function setToken(token: string): void {
  localStorage.setItem('vici_jwt', token);
}

export function clearToken(): void {
  localStorage.removeItem('vici_jwt');
}

export function authHeaders(extra: Record<string, string> = {}): HeadersInit {
  const token = getToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: { ...authHeaders(), ...(options.headers as Record<string, string> ?? {}) },
  });
  if (res.status === 401) {
    clearToken();
    window.location.href = '/app/login';
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    let msg = `${res.status}`;
    try {
      const body = await res.json() as { message?: string };
      msg = body.message ?? msg;
    } catch {
      msg = await res.text();
    }
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}
