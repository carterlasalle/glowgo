"use client";

import Link from "next/link";
import { GlowBurst } from "@/components/ui";
import { motion } from "motion/react";

export default function LandingPage() {
  return (
    <div className="relative overflow-hidden">
      <div className="pointer-events-none absolute -right-24 -top-32 h-[420px] w-[420px] rounded-full bg-amber/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 left-[10%] h-[200px] w-[200px] rounded-full bg-coral/25 blur-3xl" />

      <section className="mx-auto max-w-6xl px-4 pb-20 pt-16">
        <span className="chip chip-amber" data-testid="hero-badge">
          ☀️ Mobile spray tan marketplace
        </span>
        <GlowBurst>
          <h1 className="mt-4 max-w-2xl text-5xl font-bold leading-[1.05] sm:text-6xl">
            A golden hour,<br />
            <span className="italic text-coral-deep">delivered to your door.</span>
          </h1>
        </GlowBurst>
        <p className="mt-4 max-w-lg text-lg text-ink-soft">
          Certified spray tan artists come to your home, hotel, or office. Book in minutes,
          glow for weeks — every artist verified, every booking deposit-protected.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/signup?role=client" className="btn btn-primary btn-lg" data-testid="cta-client">
            Find my glow
          </Link>
          <Link href="/signup?role=provider" className="btn btn-dark btn-lg" data-testid="cta-provider">
            Become an artist
          </Link>
        </div>
        <div className="mt-10 flex flex-wrap gap-8">
          {[
            ["8+", "verified artists"],
            ["20+", "bookings completed"],
            ["★ 4.9", "average rating"],
          ].map(([v, l]) => (
            <div key={l}>
              <div className="font-display text-3xl font-bold">{v}</div>
              <div className="text-sm text-ink-soft">{l}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="border-t border-line bg-cream/40 py-14">
        <div className="mx-auto grid max-w-6xl gap-4 px-4 md:grid-cols-2">
          <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="card">
            <h3 className="font-display text-xl">For clients</h3>
            <ul className="mt-3 space-y-1.5 text-sm text-ink-soft">
              <li>• Find artists near you on the map, see real availability</li>
              <li>• Book with a small deposit — protected by our policy</li>
              <li>• Pay the balance after your tan, tip right in the app</li>
              <li>• Verified reviews with prep guidance for every service</li>
            </ul>
            <Link href="/signup?role=client" className="btn btn-primary btn-sm mt-4">
              Get started →
            </Link>
          </motion.div>
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            className="card"
          >
            <h3 className="font-display text-xl">For artists</h3>
            <ul className="mt-3 space-y-1.5 text-sm text-ink-soft">
              <li>• Set your own prices, radius, and hours</li>
              <li>• No-shows don&apos;t hurt — deposits protect your time</li>
              <li>• Weekly payouts straight to your bank</li>
              <li>• Badges for license, insurance &amp; sanitation certs</li>
            </ul>
            <Link href="/signup?role=provider" className="btn btn-dark btn-sm mt-4">
              Apply to join →
            </Link>
          </motion.div>
        </div>

        <div className="mx-auto mt-14 max-w-4xl px-4 text-center">
          <h2 className="font-display text-3xl">How it works</h2>
          <div className="mt-8 flex flex-wrap justify-center gap-10">
            {[
              ["1", "Book", "Pick your artist, service & time. Deposit only."],
              ["2", "Glow", "Your artist arrives with tent, gun & playlist."],
              ["3", "Shine", "Pay balance, tip, review — earn GlowPoints."],
            ].map(([n, t, d]) => (
              <div key={n} className="max-w-[220px] text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-plum font-display text-lg text-[#f3e7ee]">
                  {n}
                </div>
                <b className="mt-2 block">{t}</b>
                <span className="text-sm text-ink-soft">{d}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-line py-10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-start justify-between gap-6 px-4 text-sm text-ink-soft">
          <div>
            <Link href="/" className="font-display text-lg font-bold text-espresso">
              glow<span className="text-amber">go</span>
            </Link>
            <p className="mt-1 text-xs">Mobile spray tan marketplace. 18+ only.</p>
          </div>
          <div className="flex gap-6">
            <Link href="/login">Client log in</Link>
            <Link href="/signup?role=provider">Artist signup</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
