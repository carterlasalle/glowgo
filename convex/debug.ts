import { action } from "./_generated/server";
import { retrieveAccount } from "@convex-dev/auth/server";

// Debug: replicate the auth:signIn action path exactly (action ctx → retrieveAccount).
export const checkAccountAction = action({
  args: {},
  handler: async (ctx) => {
    try {
      const res = await retrieveAccount(ctx as any, {
        provider: "password",
        account: { id: "provider1@glowgo.test", secret: "Password123" },
      });
      return {
        ok: true,
        accountId: res.account?._id ?? null,
        userId: (res.account as any)?.userId ?? null,
        userResolved: !!res.user,
      };
    } catch (e: any) {
      return { ok: false, error: (e?.message ?? String(e)).slice(0, 300) };
    }
  },
});
