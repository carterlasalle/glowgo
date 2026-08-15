import { action } from "./_generated/server";
import { createAccount } from "@convex-dev/auth/server";

// Creates password auth accounts for demo users so E2E can log in directly.
// Called from the seed mutation via runAction (createAccount needs an action ctx).
export const createDemoAccounts = action({
  args: {},
  handler: async (ctx) => {
    const accounts: { email: string; password: string; name: string; role: "client" | "provider" | "admin" }[] = [];
    const PASSWORD = "Password123";
    const providerNames = [
      "Dana Reyes", "Monique Carter", "Sofia Nguyen", "Priya Sharma", "Tasha Williams",
      "Elena Petrova", "Jordan Blake", "Carmen Diaz",
    ];
    providerNames.forEach((name, i) => {
      accounts.push({ email: `provider${i + 1}@glowgo.test`, password: PASSWORD, name, role: "provider" });
    });
    const clientNames = [
      "Ava Mitchell", "Liam Carter", "Emma Brooks", "Noah Davis", "Olivia Grant", "Ethan Reed",
      "Sophia Wells", "Mason Cole", "Isabella Ford", "Lucas Hayes", "Mia Powell", "Elijah Stone",
    ];
    clientNames.forEach((name) => {
      const [first, last] = name.toLowerCase().split(" ");
      accounts.push({ email: `${first}${last}@glowgo.test`, password: PASSWORD, name, role: "client" });
    });
    accounts.push({ email: "admin@glowgo.app", password: "Admin!23456", name: "GlowGo Ops", role: "admin" });
    accounts.push({ email: "newprovider@glowgo.test", password: PASSWORD, name: "Kendra Lewis", role: "provider" });

    let created = 0;
    const errors: string[] = [];
    for (const a of accounts) {
      try {
        await createAccount(ctx, {
          provider: "password",
          account: { id: a.email, secret: a.password },
          profile: { email: a.email, name: a.name, role: a.role },
        });
        created++;
      } catch (e: any) {
        errors.push(a.email + ": " + (e?.message ?? String(e)));
      }
    }
    if (errors.length > 0) throw new Error("Account errors: " + errors.slice(0, 3).join(" | "));
    return created;
  },
});
