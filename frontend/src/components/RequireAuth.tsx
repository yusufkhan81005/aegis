import { useEffect, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { ApiError, fetchMe } from "../api/client";
import { useAuthStore } from "../store/auth";

/** Blocks protected pages until the demo user is signed in, and refreshes the user profile once. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const token = useAuthStore((s) => s.token);
  const setUser = useAuthStore((s) => s.setUser);
  const logout = useAuthStore((s) => s.logout);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchMe()
      .then((user) => {
        if (!cancelled) setUser(user);
      })
      .catch((error: unknown) => {
        if (!cancelled && error instanceof ApiError && error.status === 401) logout();
      });
    return () => {
      cancelled = true;
    };
  }, [token, setUser, logout]);

  if (!token) return <Navigate to="/login" replace />;
  return <>{children}</>;
}
