import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { validateClientToken } from "@/lib/client-auth";
import { writeLog, getClientIp } from "@/lib/logger";

const bodySchema = z.object({
  reason: z.string().min(3).max(300),
  processes: z.array(z.string().min(1).max(64)).max(64).optional(),
});

// POST /api/client/security/violation
// Auth: Bearer <client_token>
// Immediately revokes the current token's license and all active tokens for it.
export async function POST(request: NextRequest) {
  const validated = await validateClientToken(request);
  if (!validated) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", issues: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const ip = getClientIp(request);
  const reason = parsed.data.reason.trim();
  const processes = (parsed.data.processes ?? []).slice(0, 64);

  await db.$transaction(async (tx) => {
    await tx.license.update({
      where: { id: validated.licenseId },
      data: { status: "REVOKED" },
    });

    await tx.token.updateMany({
      where: { licenseId: validated.licenseId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });

  await writeLog({
    type: "LICENSE_REVOKED",
    userId: validated.userId ?? undefined,
    message: "License auto-revoked by client security policy",
    meta: {
      licenseId: validated.licenseId,
      tokenId: validated.tokenId,
      reason,
      processes,
    },
    ip,
  });

  return Response.json({ ok: true, revoked: true });
}

