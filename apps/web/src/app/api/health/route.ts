import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Health gate for Launchpad / load balancers. Returns 200 when the app is up.
export async function GET() {
  return NextResponse.json({ ok: true, service: "glowgo" });
}
