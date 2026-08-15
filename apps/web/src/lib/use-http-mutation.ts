"use client";

import { useCallback } from "react";

// The WebSocket mutation path on this self-hosted backend does not
// reliably propagate the auth identity (verified via frame capture + whoami
// probes). The HTTP endpoint (/api/mutation with a Bearer token) is proven
// 100% reliable — route ALL mutations through it.
const CONVEX_URL = process.env.NEXT_PUBLIC_CONVEX_URL ?? "http://127.0.0.1:3210";
const JWT_KEY = "__convexAuthJWT_http1270013210";

export function useHttpMutation<Args extends Record<string, unknown>, Result>(path: string) {
  return useCallback(
    async (args: Args): Promise<Result> => {
      const token = localStorage.getItem(JWT_KEY) ?? "";
      const res = await fetch(`${CONVEX_URL}/api/mutation`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ path, format: "json", args }),
      });
      const data = await res.json();
      if (data.status !== "success") {
        console.log("MUT-ERR", path, JSON.stringify(data).slice(0, 300));
        const msg = String(data.errorMessage ?? "mutation failed")
          .replace(/\[Request ID[^\]]*\]\s*/g, "")
          .slice(0, 300);
        throw new Error(msg);
      }
      return data.value as Result;
    },
    [path],
  );
}

// drop-in alias so existing call sites (`useMutation(api.x.y)` → `useMutation("x:y")`)
// work unchanged
export { useHttpMutation as useMutation };
