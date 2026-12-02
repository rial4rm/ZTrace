// GET /api/client/commands/pending
// Returns pending commands for the authenticated client license.
// Authorization: Bearer <client_token>

import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { validateClientToken } from "@/lib/client-auth";
import { markClientHeartbeat } from "@/lib/client-presence";

export async function GET(request: NextRequest) {
  const validated = await validateClientToken(request);
  if (!validated) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Heartbeat: in-memory ping-pong marker (no DB write).
  markClientHeartbeat(validated.licenseId);

  // Claim a bounded batch in a transaction.
  // Important: only return commands that THIS poller actually moved
  // from PENDING -> EXECUTING, preventing duplicate execution loops.
  const commands = await db.$transaction(async (tx) => {
    const candidates = await tx.command.findMany({
      where: {
        licenseId: validated.licenseId,
        status: "PENDING",
        queuedAt: { lte: new Date() },
      },
      orderBy: { queuedAt: "asc" },
      take: 10,
    });

    if (candidates.length === 0) return candidates;

    const claimed: typeof candidates = [];
    const claimedAt = new Date();
    for (const cmd of candidates) {
      const moved = await tx.command.updateMany({
        where: {
          id: cmd.id,
          status: "PENDING",
        },
        data: {
          status: "EXECUTING",
          executingAt: claimedAt,
        },
      });
      if (moved.count === 1) claimed.push(cmd);
    }

    return claimed;
  });

  return Response.json({
    commands: commands.map(c => ({
      id:      c.id,
      type:    c.type,
      payload: c.payload ?? {},
    })),
  });
}
