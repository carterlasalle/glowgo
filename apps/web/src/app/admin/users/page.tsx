"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { StatusPill } from "@/components/ui";
import { useToast } from "@/components/toast";
import { AdminShell } from "../shell";

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const ROLE_CHIP: Record<string, string> = {
  client: "chip-sage",
  provider: "chip-amber",
  admin: "chip-plum",
};

export default function AdminUsersPage() {
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const users = useQuery(api.adminQueries.adminUsers, { q: submitted });
  const setUserStatus = useMutation("admin:setUserStatus");
  const toast = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function toggle(userId: Id<"users">, action: "suspend" | "restore") {
    setBusyId(userId);
    try {
      await setUserStatus({ userId, action });
      toast(action === "suspend" ? "User suspended" : "User restored");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminShell title="Users">
      <form
        className="mb-4 flex max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(query.trim());
        }}
      >
        <input
          className="input"
          placeholder="Search name or email…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="user-q"
        />
        <button className="btn btn-dark btn-sm shrink-0" type="submit">
          Search
        </button>
      </form>

      <div className="card overflow-x-auto !p-0">
        <table className="w-full min-w-[640px] text-left text-sm" data-testid="users-table">
          <thead>
            <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-faint">
              <th className="px-5 py-3 font-semibold">User</th>
              <th className="px-3 py-3 font-semibold">Role</th>
              <th className="px-3 py-3 font-semibold">Status</th>
              <th className="px-3 py-3 font-semibold">Joined</th>
              <th className="px-5 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {users === undefined &&
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="border-b border-line/60 last:border-0">
                  <td colSpan={5} className="px-5 py-3">
                    <div className="h-4 animate-pulse rounded bg-cream" />
                  </td>
                </tr>
              ))}
            {users?.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-ink-soft">
                  No users match “{submitted}”.
                </td>
              </tr>
            )}
            {users?.map((u) => (
              <tr key={u._id} className="border-b border-line/60 last:border-0">
                <td className="px-5 py-3">
                  <b className="text-espresso">{u.name}</b>
                  <div className="text-xs text-ink-faint">{u.email}</div>
                </td>
                <td className="px-3 py-3">
                  <span className={`chip ${ROLE_CHIP[u.role] ?? "chip"}`}>{u.role}</span>
                </td>
                <td className="px-3 py-3">
                  <StatusPill status={u.status} />
                </td>
                <td className="px-3 py-3 text-sm text-ink-soft">{fmtDate(u._creationTime)}</td>
                <td className="px-5 py-3 text-right">
                  {u.role !== "admin" &&
                    (u.status === "active" ? (
                      <button
                        className="btn btn-danger btn-sm"
                        disabled={busyId === u._id}
                        onClick={() => toggle(u._id, "suspend")}
                        data-testid={`suspend-${u._id}`}
                      >
                        Suspend
                      </button>
                    ) : (
                      <button
                        className="btn btn-ok btn-sm"
                        disabled={busyId === u._id}
                        onClick={() => toggle(u._id, "restore")}
                        data-testid={`restore-${u._id}`}
                      >
                        Restore
                      </button>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
