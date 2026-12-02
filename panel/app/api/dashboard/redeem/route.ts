// POST /api/dashboard/redeem
// Authenticated user claims an unassigned license key.
//
// Rules:
//   - Key must exist, be ACTIVE, not expired, and have no owner yet
//   - User must not already own a non-revoked license
//   - Key format validated by regex before any DB query (no timing oracle)

import { NextRequest } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { writeLog, getClientIp } from "@/lib/logger";

const LICENSE_KEY_REGEX = /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const bodySchema = z.object({
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(LICENSE_KEY_REGEX, "Invalid license key format"),
});

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Defensive: ensure the session's user exists in DB to avoid FK violations.
  // If auth cookies are out-of-sync with DB or a different DATABASE_URL was used
  // during login, the user row may be missing.
  const userExists = await db.user.findUnique({
    where: { id: session.user.id },
    select: { id: true },
  });
  if (!userExists) {
    return Response.json(
      { error: "Account not initialized for this session. Please sign out and sign in again." },
      { status: 409 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid license key format" }, { status: 422 });
  }

  const { key } = parsed.data;
  const ip = getClientIp(request);

  // ── One license per user ────────────────────────────────────────────────────
  const existing = await db.license.findFirst({
    where: { userId: session.user.id, status: { not: "REVOKED" } },
  });
  if (existing) {
    return Response.json(
      { error: "You already have an active license on this account" },
      { status: 409 }
    );
  }

  // ── Look up the key ─────────────────────────────────────────────────────────
  const license = await db.license.findUnique({ where: { key } });

  // Use the same error message whether the key doesn't exist or is already
  // claimed — prevents enumeration of valid key prefixes.
  if (!license || license.userId !== null) {
    return Response.json({ error: "Invalid or already redeemed key" }, { status: 404 });
  }

  if (license.status === "REVOKED") {
    return Response.json({ error: "This license has been revoked" }, { status: 403 });
  }

  // Check expiry (auto-expire if needed)
  if (license.expiresAt && license.expiresAt < new Date()) {
    await db.license.update({ where: { id: license.id }, data: { status: "EXPIRED" } });
    return Response.json({ error: "This license has expired" }, { status: 403 });
  }

  // ── Claim ───────────────────────────────────────────────────────────────────
  const updated = await db.license.update({
    where: { id: license.id },
    data: { userId: session.user.id },
    select: { id: true, plan: true, expiresAt: true, status: true },
  });

  await writeLog({
    type: "LICENSE_REDEEMED",
    userId: session.user.id,
    message: `License redeemed: ${key.slice(0, 4)}-****-****-****`,
    meta: { licenseId: license.id, plan: license.plan },
    ip,
  });

  return Response.json({
    ok: true,
    plan: updated.plan,
    expiresAt: updated.expiresAt,
    status: updated.status,
  });
}
