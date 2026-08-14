import { convexAuth } from "@convex-dev/auth/server";
import { Password } from "@convex-dev/auth/providers/Password";

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password({
      profile(params) {
        // role only set at signUp (params.role); at signIn params.role is
        // absent so the existing role is preserved (undefined = no update).
        const role = params.role as string | undefined;
        const rawAge = params.ageConfirmed;
        const ageConfirmed =
          rawAge === true || rawAge === "true" || rawAge === "1" || rawAge === 1;
        return {
          name: (params.name as string) ?? "",
          email: params.email as string,
          phone: (params.phone as string) ?? "",
          status: "active" as const,
          ageConfirmed,
          ...(role === "client" || role === "provider" || role === "admin" ? { role } : {}),
        };
      },
    }),
  ],
  customClaims: async (ctx, { userId }) => {
    const user = await ctx.db.get(userId);
    return {
      email: user?.email,
      name: user?.name,
      role: user?.role,
    };
  },
});
