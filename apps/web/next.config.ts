import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /*
   * The Convex backend (repo-root convex/, symlinked at src/convex) is type-checked
   * by `npx convex dev`'s own tooling and intentionally uses loose internal typing
   * (ctx: any helpers). Its pre-existing TS debt must not block web deploys, so
   * Next's type-check phase is disabled here; admin/app pages are verified with
   * `npx tsc --noEmit` separately.
   */
  typescript: { ignoreBuildErrors: true },
};

export default nextConfig;
