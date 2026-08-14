"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useConvexAuth } from "@/components/auth-context";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/** Client-area guard: browsing is public; logged-in providers/admins get
 *  routed to their own apps. Role enforcement happens in mutations/queries. */
export default function ClientLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const me = useQuery(api.users.me);
  const router = useRouter();

  useEffect(() => {
    if (isLoading || !isAuthenticated || !me) return;
    if (me.role === "provider") router.replace("/provider");
    if (me.role === "admin") router.replace("/admin");
  }, [isLoading, isAuthenticated, me, router]);

  return <>{children}</>;
}
