import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { User } from "../api/client";

interface AuthState {
  token: string | null;
  user: User | null;
  setAuth: (token: string, user: User) => void;
  setUser: (user: User) => void;
  logout: () => void;
}

export const TOKEN_STORAGE_KEY = "aegis_token";

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setAuth: (token, user) => {
        try {
          localStorage.setItem(TOKEN_STORAGE_KEY, token);
        } catch {
          /* storage may be unavailable in private mode; the in-memory token still works */
        }
        set({ token, user });
      },
      setUser: (user) => set({ user }),
      logout: () => {
        try {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
        } catch {
          /* ignore */
        }
        set({ token: null, user: null });
      },
    }),
    { name: "aegis_auth" },
  ),
);
