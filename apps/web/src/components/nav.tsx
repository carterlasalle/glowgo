"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useConvexAuth } from "@/components/auth-context";
import { api } from "@/convex/_generated/api";
import { useQuery } from "convex/react";
import { Bell } from "lucide-react";

export function TopNav() {
  const pathname = usePathname();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const me = useQuery(api.users.me);
  const unread = useQuery(api.queries.unreadCount);

  if (pathname.startsWith("/admin")) return null;

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-ivory/90 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
        <Link href="/" className="font-display text-xl font-bold tracking-tight text-espresso" data-testid="logo">
          glow<span className="text-amber">go</span>
        </Link>
        <nav className="ml-auto flex items-center gap-1">
          {!isLoading && isAuthenticated && me && (
            <>
              {me.role === "client" && (
                <>
                  <NavLink href="/app" active={pathname.startsWith("/app") && !pathname.startsWith("/app/bookings")}>
                    Find a tan
                  </NavLink>
                  <NavLink href="/app/bookings" active={pathname.startsWith("/app/bookings")}>
                    My bookings
                  </NavLink>
                </>
              )}
              {me.role === "provider" && (
                <>
                  <NavLink href="/provider" active={pathname === "/provider"}>Today</NavLink>
                  <NavLink href="/provider/schedule" active={pathname.startsWith("/provider/schedule")}>Schedule</NavLink>
                  <NavLink href="/provider/earnings" active={pathname.startsWith("/provider/earnings")}>Earnings</NavLink>
                </>
              )}
              {me.role === "admin" && <NavLink href="/admin">Admin</NavLink>}
              <Link
                href="/app/notifications"
                className="relative rounded-full p-2 text-ink hover:bg-cream"
                data-testid="nav-bell"
                aria-label="Notifications"
              >
                <Bell size={18} />
                {!!unread && (
                  <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-coral" data-testid="bell-dot" />
                )}
              </Link>
              <Link
                href={me.role === "provider" ? "/provider/profile" : "/app/profile"}
                className="ml-1 flex h-8 w-8 items-center justify-center rounded-full bg-plum text-sm font-bold text-[#f3e7ee]"
                data-testid="avatar"
              >
                {me.name?.[0]?.toUpperCase() ?? "?"}
              </Link>
            </>
          )}
          {!isLoading && !isAuthenticated && (
            <>
              <NavLink href="/login">Log in</NavLink>
              <Link href="/signup" className="btn btn-primary btn-sm" data-testid="signup-link">
                Get glowing
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

function NavLink({ href, active, children }: { href: string; active?: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded-full px-3 py-1.5 text-sm font-medium ${
        active ? "bg-espresso text-ivory" : "text-ink hover:bg-cream"
      }`}
    >
      {children}
    </Link>
  );
}
