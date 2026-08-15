import { ReactNode } from "react";
import { motion } from "motion/react";

export const fmtMoney = (cents: number) => {
  const neg = cents < 0;
  const a = Math.abs(cents);
  const s = Math.floor(a / 100).toLocaleString("en-US") + "." + String(a % 100).padStart(2, "0");
  return (neg ? "-$" : "$") + s;
};

export const fmtTime = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export const fmtTimeShort = (ms: number) =>
  new Date(ms).toLocaleString("en-US", { hour: "numeric", minute: "2-digit" });

export function Stars({ rating }: { rating: number }) {
  const n = Math.round(rating);
  return (
    <span className="stars" aria-label={`${rating} out of 5`}>
      {"★".repeat(Math.max(0, Math.min(5, n)))}
      {"☆".repeat(Math.max(0, 5 - Math.min(5, n)))}
    </span>
  );
}

const STATUS: Record<string, { label: string; cls: string }> = {
  requested: { label: "Awaiting confirmation", cls: "pill-warn" },
  confirmed: { label: "Confirmed", cls: "pill-ok" },
  in_progress: { label: "In progress", cls: "pill-ok" },
  completed: { label: "Completed", cls: "pill-ok" },
  reviewed: { label: "Reviewed", cls: "pill-muted" },
  cancelled: { label: "Cancelled", cls: "pill-danger" },
  no_show: { label: "No-show", cls: "pill-danger" },
  disputed: { label: "Disputed", cls: "pill-warn" },
  refunded: { label: "Refunded", cls: "pill-muted" },
  pending: { label: "Pending", cls: "pill-warn" },
  approved: { label: "Approved", cls: "pill-ok" },
  rejected: { label: "Rejected", cls: "pill-danger" },
  suspended: { label: "Suspended", cls: "pill-danger" },
  visible: { label: "Visible", cls: "pill-ok" },
  hidden: { label: "Hidden", cls: "pill-muted" },
  open: { label: "Open", cls: "pill-warn" },
  resolved: { label: "Resolved", cls: "pill-ok" },
  dismissed: { label: "Dismissed", cls: "pill-muted" },
  paid: { label: "Paid", cls: "pill-ok" },
  active: { label: "Active", cls: "pill-ok" },
};

export function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, cls: "pill-muted" };
  return (
    <span className={s.cls} data-testid={`status-${status}`}>
      {s.label}
    </span>
  );
}

export function Card({ children, className = "", hover = false, ...rest }: { children: ReactNode; className?: string; hover?: boolean } & Record<string, unknown>) {
  return <div className={`card ${hover ? "card-hover" : ""} ${className}`} {...rest}>{children}</div>;
}

export function GlowBurst({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ scale: 0.94, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 22 }}
    >
      {children}
    </motion.div>
  );
}

export function Empty({ emoji, title, body, action }: { emoji: string; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="py-10 text-center text-ink-soft">
      <div className="mb-2 text-4xl">{emoji}</div>
      <div className="font-semibold text-ink">{title}</div>
      {body && <p className="mt-1 text-sm">{body}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
