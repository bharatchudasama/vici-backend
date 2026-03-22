import { apiFetch, setToken } from './client';
import type { LoginResponse, RegisterResponse, AuthUser } from '../types/auth';

export async function login(email: string, password: string): Promise<LoginResponse> {
  const data = await apiFetch<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  setToken(data.accessToken);
  return data;
}

export async function register(
  email: string,
  password: string,
  name: string,
): Promise<RegisterResponse> {
  const data = await apiFetch<RegisterResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, name }),
  });
  setToken(data.accessToken);
  return data;
}

export async function me(): Promise<{ user: AuthUser }> {
  return apiFetch('/auth/me');
}
