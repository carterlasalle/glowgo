"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { useConvexAuth } from "@/components/auth-context";
import { useToast } from "@/components/toast";
import { authSignIn, PENDING_AUTH } from "@/lib/auth";
import { motion } from "motion/react";

export default function SignupPage() {
  const ensureUser = useMutation("users:ensureUser");
  const { isAuthenticated, isLoading } = useConvexAuth();
  const router = useRouter();
  const toast = useToast();
  const [role, setRole] = useState<"client" | "provider">("client");
  const [busy, setBusy] = useState(false);

  // resume after the auth-reload: provision role profile + redirect
  useEffect(() => {
    const pending = sessionStorage.getItem(PENDING_AUTH);
    if (!pending || isLoading || !isAuthenticated) return;
    sessionStorage.removeItem(PENDING_AUTH);
    let params: Record<string, string> = {};
    try {
      params = JSON.parse(pending);
    } catch {
      /* ignore */
    }
    const name = params.name ?? "";
    const r = (params.role as "client" | "provider") ?? "client";
    (async () => {
      try {
        await ensureUser({ name, role: r, ageConfirmed: true, referralCode: params.ref || undefined });
        toast("Welcome to GlowGo!");
        router.push(r === "provider" ? "/provider/application" : "/app");
      } catch (err: any) {
        toast(err?.message ?? "Signup failed");
        setBusy(false);
      }
    })();
  }, [ensureUser, isAuthenticated, isLoading, router, toast]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const name = String(fd.get("name") ?? "");
    const email = String(fd.get("email") ?? "");
    const password = String(fd.get("password") ?? "");
    const age = fd.get("age_confirm") === "1";
    const ref = String(fd.get("ref") ?? "");

    try {
      await authSignIn("signUp", { email, password, name, role, ageConfirmed: String(age), ref });
    } catch (err: any) {
      toast(err?.message ?? "Signup failed");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="mb-6 text-center">
        <Link href="/" className="font-display text-2xl font-bold">
          glow<span className="text-amber">go</span>
        </Link>
        <p className="mt-1 text-sm text-ink-soft">One account, 30 seconds, then the glow.</p>
      </div>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="card">
        <form onSubmit={onSubmit} data-testid="signup-form">
          <div className="field">
            <label>I want to…</label>
            <select className="input" value={role} onChange={(e) => setRole(e.target.value as any)} data-testid="role-select">
              <option value="client">Book a spray tan</option>
              <option value="provider">Offer spray tan services</option>
            </select>
          </div>
          <div className="field">
            <label>Full name</label>
            <input className="input" name="name" required data-testid="signup-name" />
          </div>
          <div className="field">
            <label>Email</label>
            <input className="input" type="email" name="email" required data-testid="signup-email" />
          </div>
          <div className="field">
            <label>Password</label>
            <input className="input" type="password" name="password" minLength={8} required data-testid="signup-password" />
            <div className="hint">8+ characters.</div>
          </div>
          {role === "client" && (
            <div className="field">
              <label>Referral code (optional)</label>
              <input className="input" name="ref" data-testid="signup-ref" />
            </div>
          )}
          <label className="mb-3 flex items-start gap-2 text-sm text-ink">
            <input type="checkbox" name="age_confirm" value="1" required data-testid="signup-age" />
            I confirm I am 18 or older.
          </label>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy} data-testid="signup-submit">
            {busy ? "Creating account…" : "Create account"}
          </button>
        </form>
        <p className="mt-3 text-center text-sm text-ink-soft">
          Already glowing?{" "}
          <Link href="/login" className="text-coral-deep">
            Log in
          </Link>
        </p>
      </motion.div>
      <div className="card mt-3 text-xs text-ink-soft" style={{ background: "var(--warn-soft)" }}>
        <b>Demo accounts</b> — password <code>Password123</code>: client1@glowgo.test · provider1@glowgo.test ·
        admin@glowgo.app (Admin!23456)
      </div>
    </div>
  );
}
