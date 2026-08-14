"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useConvexAuth } from "@/components/auth-context";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/** Redirects unauthenticated users to /login; enforces optional role. */
export default function AuthGuard({
  children,
  role,
}: {
  children: React.ReactNode;
  role?: "client" | "provider" | "admin";
}) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const me = useQuery(api.users.me);
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.replace("/login");
      return;
    }
    if (role && me && me.role !== role) {
      router.replace(me.role === "provider" ? "/provider" : me.role === "admin" ? "/admin" : "/app");
    }
  }, [isLoading, isAuthenticated, me, role, router]);

  if (isLoading || !isAuthenticated || (role && me && me.role !== role)) {
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-md items-center justify-center">
        <div className="h-24 w-full animate-pulse rounded-[20px] bg-cream" />
      </div>
    );
  }
  return <>{children}</>;
}
