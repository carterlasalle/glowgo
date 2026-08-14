"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { ReactNode } from "react";

/**
 * Admin shell — dark espresso sidebar + content area.
 * Mirrors archive/legacy-go-internal/http/templates/admin/*.html structure.
 */
export function AdminShell({
  title,
  subtitle,
  children,
  titleTestId,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  titleTestId?: string;
}) {
  const pathname = usePathname();
  const stats = useQuery(api.adminQueries.adminStats);

  const counts = {
    "/admin/providers": stats?.pendingProviders ?? 0,
    "/admin/disputes": stats?.openDisputes ?? 0,
    "/admin/reports": stats?.openReports ?? 0,
  };

  const items: { href: string; emoji: string; label: string; badge?: number }[] = [
    { href: "/admin", emoji: "📊", label: "Dashboard" },
    { href: "/admin/providers", emoji: "🗂", label: "Applications", badge: counts["/admin/providers"] },
    { href: "/admin/users", emoji: "👥", label: "Users" },
    { href: "/admin/bookings", emoji: "📅", label: "Bookings" },
    { href: "/admin/disputes", emoji: "⚖️", label: "Disputes", badge: counts["/admin/disputes"] },
    { href: "/admin/reports", emoji: "🚩", label: "Reports", badge: counts["/admin/reports"] },
    { href: "/admin/reviews", emoji: "⭐", label: "Reviews" },
    { href: "/admin/payouts", emoji: "💸", label: "Payouts" },
    { href: "/admin/settings", emoji: "⚙️", label: "Settings" },
    { href: "/admin/audit", emoji: "📜", label: "Audit log" },
  ];

  const isActive = (href: string) =>
    href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="bg-espresso text-ivory lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0 lg:overflow-y-auto">
        <div className="flex items-center gap-6 px-5 py-4 lg:flex-col lg:items-stretch lg:gap-0 lg:px-4 lg:py-5">
          <Link
            href="/admin"
            className="font-display text-xl font-bold tracking-tight text-ivory"
            data-testid="admin-logo"
          >
            glow<span className="text-amber">go</span>{" "}
            <span className="text-xs font-normal text-ivory/50">ops</span>
          </Link>
          <nav className="flex flex-1 gap-1 overflow-x-auto lg:mt-5 lg:flex-col lg:overflow-visible">
            {items.map((it) => {
              const active = isActive(it.href);
              return (
                <Link
                  key={it.href}
                  href={it.href}
                  className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "bg-white/10 text-ivory"
                      : "text-ivory/65 hover:bg-white/5 hover:text-ivory"
                  }`}
                  data-testid={`nav-${it.href.replaceAll("/", "-").slice(1) || "dashboard"}`}
                  aria-current={active ? "page" : undefined}
                >
                  <span aria-hidden>{it.emoji}</span>
                  <span className="whitespace-nowrap">{it.label}</span>
                  {!!it.badge && it.badge > 0 && (
                    <span
                      className="ml-auto rounded-full bg-coral px-2 py-0.5 text-[10.5px] font-bold text-white"
                      data-testid={`nav-badge-${it.href.replaceAll("/", "-").slice(1)}`}
                    >
                      {it.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto self-center text-right text-[11px] leading-tight text-ivory/40 lg:mt-6 lg:self-auto lg:text-left">
            Simulated gateway
            <br />
            all money in test mode
          </div>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="mx-auto w-full max-w-5xl px-4 py-6 lg:px-8 lg:py-8">
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
            <h1
              className="font-display text-2xl font-bold tracking-tight text-espresso lg:text-3xl"
              data-testid={titleTestId ?? "admin-title"}
            >
              {title}
            </h1>
            {subtitle && <span className="text-xs text-ink-faint">{subtitle}</span>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
