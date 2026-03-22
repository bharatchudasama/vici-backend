import { create } from 'zustand';
import { getToken, setToken, clearToken } from '../api/client';
import type { AuthUser } from '../types/auth';

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  setAuth: (user: AuthUser, token: string) => void;
  clearAuth: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: getToken() || null,
  setAuth: (user, token) => {
    setToken(token);
    set({ user, token });
  },
  clearAuth: () => {
    clearToken();
    set({ user: null, token: null });
  },
}));
