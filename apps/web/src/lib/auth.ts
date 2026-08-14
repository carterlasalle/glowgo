"use client";

// Raw sign-in against the Convex Auth action (same wire protocol the Flutter
// client uses — verified working). Stores tokens under the auth package's
// localStorage keys so ConvexAuthProvider authenticates on reload, then
// reloads so the client is authenticated for subsequent mutations.
const CONVEX_URL = process.env.NEXT_PUBLIC_CONVEX_URL ?? "http://127.0.0.1:3210";

const storageKey = (suffix: string) => {
  const addr = CONVEX_URL.replace(/[^a-z0-9]/gi, "");
  return `__convexAuth${suffix}_${addr}`;
};

export const PENDING_AUTH = "gg_pending_auth";

export async function authSignIn(flow: "signIn" | "signUp", params: Record<string, string>) {
  const res = await fetch(`${CONVEX_URL}/api/action`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      path: "auth:signIn",
      format: "json",
      args: { provider: "password", params: { ...params, flow } },
    }),
  });
  const data = await res.json();
  if (data.status !== "success" || !data.value?.tokens?.token) {
    const msg = data.errorMessage ?? "Sign-in failed";
    throw new Error(msg.includes("InvalidAccountId") ? "Invalid email or password" : msg);
  }
  localStorage.setItem(storageKey("JWT"), data.value.tokens.token);
  localStorage.setItem(storageKey("RefreshToken"), data.value.tokens.refreshToken);
  sessionStorage.setItem(PENDING_AUTH, JSON.stringify(params));
  // reload so ConvexAuthProvider authenticates from storage
  window.location.reload();
}

export async function authSignOut() {
  localStorage.removeItem(storageKey("JWT"));
  localStorage.removeItem(storageKey("RefreshToken"));
  window.location.href = "/";
}
