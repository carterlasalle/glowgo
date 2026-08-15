"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@/lib/use-http-mutation";
import { api } from "@/convex/_generated/api";
import { useToast } from "@/components/toast";
import { authSignIn } from "@/lib/auth";
import { motion } from "motion/react";

export default function HydrateTest() {
  const [n, setN] = useState(0);
  const router = useRouter();
  const toast = useToast();
  const ensure = useMutation("users:ensureUser");
  useEffect(() => {
    document.documentElement.setAttribute("data-hydrated", "yes");
    console.log("hydrate-test: mounted", typeof authSignIn);
  }, [ensure]);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <h1>Hydrate test</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setN(n + 1);
        }}
        data-testid="ht-form"
      >
        <input name="email" data-testid="ht-email" />
        <button type="submit" data-testid="ht-btn">
          count {n}
        </button>
      </form>
    </motion.div>
  );
}
