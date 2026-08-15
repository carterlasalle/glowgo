import { ConvexReactClient } from "convex/react";

// NEXT_PUBLIC_CONVEX_URL is injected at build time (Vercel env / .env.local);
// the fallback keeps local + preview builds working without it.
export const convex = new ConvexReactClient(
  process.env.NEXT_PUBLIC_CONVEX_URL ?? "http://127.0.0.1:3210",
  { verbose: false },
);
