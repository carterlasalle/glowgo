"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuthActions } from "@convex-dev/auth/react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useToast } from "@/components/toast";
import { motion } from "motion/react";

export default function LoginPage() {
  const { signIn } = useAuthActions();
  const ensureUser = useMutation(api.users.ensureUser);
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email") ?? "");
    const password = String(fd.get("password") ?? "");
    try {
      await signIn("password", { flow: "signIn", email, password });
      await new Promise((r) => setTimeout(r, 250));
      await ensureUser({ name: "", role: "client", ageConfirmed: true });
      toast("Welcome back!");
      router.push("/");
      router.refresh();
    } catch (err: any) {
      toast(err?.message ?? "Invalid email or password");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="mb-6 text-center">
        <Link href="/" className="font-display text-2xl font-bold">
          glow<span className="text-amber">go</span>
        </Link>
        <p className="mt-1 text-sm text-ink-soft">Log in to book your next glow.</p>
      </div>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="card">
        <form onSubmit={onSubmit} data-testid="login-form">
          <div className="field">
            <label>Email</label>
            <input className="input" type="email" name="email" required autoComplete="email" data-testid="login-email" />
          </div>
          <div className="field">
            <label>Password</label>
            <input className="input" type="password" name="password" required autoComplete="current-password" data-testid="login-password" />
          </div>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy} data-testid="login-submit">
            {busy ? "Logging in…" : "Log in"}
          </button>
        </form>
        <p className="mt-3 text-center text-sm text-ink-soft">
          New here?{" "}
          <Link href="/signup" className="text-coral-deep">
            Create an account
          </Link>
        </p>
      </motion.div>
    </div>
  );
}
