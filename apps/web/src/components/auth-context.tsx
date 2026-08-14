"use client";

import { createContext, useContext, useLayoutEffect, useState, ReactNode } from "react";
import { convex } from "@/lib/convex";

// The @convex-dev/auth React client's token plumbing (ConvexProviderWithAuth)
// overrides setAuth with a fetcher that produces no identity on WebSocket
// mutations in this environment. Replace it with a minimal provider that
// wires the stored JWT directly into the Convex client — proven working.

const JWT_KEY = "__convexAuthJWT_http1270013210";

interface AuthState {
  isLoading: boolean;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthState>({ isLoading: true, isAuthenticated: false });

export function useConvexAuth(): AuthState {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ isLoading: true, isAuthenticated: false });

  // layout effect: runs BEFORE child query effects so the WebSocket connects
  // authenticated — mutations (which need the identity) then carry the token.
  useLayoutEffect(() => {
    let active = true;
    const apply = () => {
      const token = localStorage.getItem(JWT_KEY);
      if (token) {
        convex.setAuth(() => Promise.resolve(token));
        if (active) setState({ isLoading: false, isAuthenticated: true });
      } else {
        convex.clearAuth();
        if (active) setState({ isLoading: false, isAuthenticated: false });
      }
    };
    apply();
    window.addEventListener("storage", apply);
    return () => {
      active = false;
      window.removeEventListener("storage", apply);
    };
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}
