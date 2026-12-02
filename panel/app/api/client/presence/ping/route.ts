import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { validateClientToken } from "@/lib/client-auth";
import { markClientHeartbeat } from "@/lib/client-presence";

// POST /api/client/presence/ping
// Silent keepalive for online-state checks (in-memory, no DB writes).
export async function POST(request: NextRequest) {
  const validated = await validateClientToken(request);
  if (!validated) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  markClientHeartbeat(validated.licenseId);

  // Throttled DB fallback for multi-instance/serverless deployments.
  // At most one write per ~20s per license.
  const cutoff = new Date(Date.now() - 20_000);
  await db.hwidBinding.updateMany({
    where: {
      licenseId: validated.licenseId,
      lastSeenAt: { lt: cutoff },
    },
    data: { lastSeenAt: new Date() },
  });

  return Response.json({ ok: true, ts: Date.now() });
}

