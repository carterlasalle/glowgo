import { mutation } from "./_generated/server";

// Debug: what does the identity look like inside a MUTATION on this backend?
export const whoami = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    return {
      hasIdentity: !!identity,
      subject: identity?.subject ?? null,
      email: identity?.email ?? null,
      tokenIdentifier: (identity as any)?.tokenIdentifier ?? null,
    };
  },
});
