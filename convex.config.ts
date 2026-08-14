import { defineConfig } from "convex/server";
import { auth } from "@convex-dev/auth/server";

export default defineConfig(auth, {
  convexExternalModules: ["stripe", "bcryptjs"],
});
