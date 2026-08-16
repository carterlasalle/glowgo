"use client";

import { createContext, useContext, useLayoutEffect, useState, ReactNode } from "react";
import { convex } from "@/lib/convex";
import { api } from "@/convex/_generated/api";

// The @convex-dev/auth React client's token plumbing (ConvexProviderWithAuth)
// overrides setAuth with a fetcher that produces no identity on WebSocket
// mutations in this environment. Replace it with a minimal provider that
// wires the stored JWT directly into the Convex client — proven working.
//
// RACE FIX: the server verifies the Authenticate frame asynchronously; a
// mutation sent before verification completes executes with identity null.
// We (1) prime the identity with an authenticated query at page load and
// (2) expose ensureAuthed() so critical mutations can await server-confirmed
// identity before firing.

const CONVEX_URL = process.env.NEXT_PUBLIC_CONVEX_URL ?? "http://127.0.0.1:3210";
// Must match the storage key used by lib/auth.ts (which derives it from the
// same CONVEX_URL), so prod deployments read the tokens stored under the
// production URL's key — not the localhost one.
const JWT_KEY = `__convexAuthJWT_${CONVEX_URL.replace(/[^a-z0-9]/gi, "")}`;

interface AuthState {
  isLoading: boolean;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthState>({ isLoading: true, isAuthenticated: false });

export function useConvexAuth(): AuthState {
  return useContext(AuthContext);
}

/** Resolves once the server has confirmed our identity: `users.me` returns a
 * user ONLY after the WS identity flip — and Convex re-runs queries on
 * identity change, so this converges deterministically. Mutations execute
 * once and cannot survive the auth race — await this before firing them. */
export async function ensureAuthed(): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const me = await convex.query(api.users.me);
    if (me) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("authentication timeout");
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
        // prime the server-side identity ASAP so later mutations are safe
        convex.query(api.users.me).catch(() => {});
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
