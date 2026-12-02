// Shared helper: validates a client Bearer token from Authorization header.
// Used by all /api/client/* endpoints that require a valid session token.

import { db } from "@/lib/db";
import { hashToken } from "@/lib/tokens";

export interface ValidatedToken {
  tokenId: string;
  licenseId: string;
  userId: string | null;
  plan: string;
}

/**
 * Validates the Bearer token in the Authorization header.
 * Returns the token record or null if invalid/expired/revoked.
 */
export async function validateClientToken(
  request: Request
): Promise<ValidatedToken | null> {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;

  const raw = authHeader.slice(7).trim();
  if (!raw || raw.length < 10) return null;

  const hash = hashToken(raw);

  const token = await db.token.findUnique({
    where: { tokenHash: hash },
    include: {
      license: { select: { id: true, status: true, expiresAt: true, plan: true, userId: true } },
    },
  });

  if (!token) return null;
  if (token.revokedAt) return null;
  if (token.expiresAt < new Date()) return null;
  if (token.license.status !== "ACTIVE") return null;
  if (token.license.expiresAt && token.license.expiresAt < new Date()) return null;

  return {
    tokenId: token.id,
    licenseId: token.licenseId,
    userId: token.userId,
    plan: token.license.plan,
  };
}
