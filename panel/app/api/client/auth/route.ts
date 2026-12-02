// POST /api/client/auth
// Windows client authenticates with license key + HWID hash.
// Returns a short-lived API token on success.
//
// Body: { license_key: string, hwid_hash: string }
// Response: { token: string, expires_at: string, profile: CleaningProfile }

import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { generateClientToken } from "@/lib/tokens";
import { isValidHwidHash, compareHwid } from "@/lib/hwid";
import {
  clientAuthLimiter,
  checkRateLimit,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { writeLog, getClientIp } from "@/lib/logger";

const LICENSE_KEY_REGEX =
  /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const bodySchema = z.object({
  license_key: z
    .string()
    .regex(LICENSE_KEY_REGEX, "Invalid license key format"),
  hwid_hash: z.string().refine(isValidHwidHash, "Invalid HWID hash"),
});

// Cleaning profile per plan — what operations each plan unlocks
const CLEANING_PROFILES: Record<string, string[]> = {
  PREMIUM: [
    "CLEAN_TEMP",
    "CLEAN_PREFETCH",
    "CLEAN_REGISTRY",
    "CLEAN_EVENTLOGS",
    "CLEAN_MEMORY",
    "CLEAN_ALL",
  ],
  LIFETIME_PLUS: [
    "CLEAN_TEMP",
    "CLEAN_PREFETCH",
    "CLEAN_REGISTRY",
    "CLEAN_EVENTLOGS",
    "CLEAN_MEMORY",
    "CLEAN_ALL",
    "CUSTOM_SCRIPT",
  ],
};

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  // ── Rate limit ─────────────────────────────────────────────────────────────
  const rl = await checkRateLimit(clientAuthLimiter, ip ?? "unknown");
  if (rl && !rl.success) return rateLimitResponse(rl.reset);

  // ── Parse + validate body ──────────────────────────────────────────────────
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

  const { license_key, hwid_hash } = parsed.data;

  // ── Fetch license ──────────────────────────────────────────────────────────
  const license = await db.license.findUnique({
    where: { key: license_key },
    include: { hwidBinding: true },
  });

  if (!license) {
    await writeLog({
      type: "AUTH_FAIL",
      message: "License key not found",
      meta: { license_key: license_key.slice(0, 4) + "-****-****-****" },
      ip,
    });
    // Constant-time response — don't leak whether key exists
    return Response.json({ error: "Invalid license key or HWID" }, { status: 401 });
  }

  // ── Status checks ──────────────────────────────────────────────────────────
  if (license.status === "REVOKED") {
    await writeLog({
      type: "AUTH_FAIL",
      message: "Attempted auth with revoked license",
      meta: { licenseId: license.id },
      ip,
    });
    return Response.json({ error: "Invalid license key or HWID" }, { status: 401 });
  }

  if (license.status === "EXPIRED" || (license.expiresAt && license.expiresAt < new Date())) {
    // Auto-update status if expired by time
    if (license.status === "ACTIVE" && license.expiresAt && license.expiresAt < new Date()) {
      await db.license.update({
        where: { id: license.id },
        data: { status: "EXPIRED" },
      });
    }
    return Response.json({ error: "License has expired" }, { status: 403 });
  }

  // ── HWID check ─────────────────────────────────────────────────────────────
  if (license.hwidLocked) {
    if (!license.hwidBinding) {
      // First activation — bind this HWID
      await db.hwidBinding.create({
        data: {
          licenseId: license.id,
          hwidHash: hwid_hash,
          lastSeenIp: ip,
        },
      });
    } else {
      // Subsequent auth — enforce HWID match
      if (!compareHwid(hwid_hash, license.hwidBinding.hwidHash)) {
        await writeLog({
          type: "AUTH_FAIL",
          message: "HWID mismatch",
          meta: { licenseId: license.id },
          ip,
        });
        return Response.json({ error: "Invalid license key or HWID" }, { status: 401 });
      }
      // Update last seen
      await db.hwidBinding.update({
        where: { licenseId: license.id },
        data: { lastSeenAt: new Date(), lastSeenIp: ip },
      });
    }
  }

  // ── Generate token ─────────────────────────────────────────────────────────
  const { raw, hash } = generateClientToken();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  // Enforce one active client session per license: revoke older sessions
  // before issuing the new token.
  await db.$transaction(async (tx) => {
    await tx.token.updateMany({
      where: {
        licenseId: license.id,
        label: "client-session",
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    const newSession = await tx.token.create({
      data: {
        licenseId: license.id,
        userId: license.userId ?? null, // null when license not yet assigned to a panel user
        tokenHash: hash,
        label: "client-session",
        expiresAt,
      },
    });

    // Concurrency hardening: if two auth requests race, keep the latest-issued
    // session and revoke any other active sessions for this license.
    await tx.token.updateMany({
      where: {
        licenseId: license.id,
        label: "client-session",
        revokedAt: null,
        id: { not: newSession.id },
        OR: [
          { createdAt: { lt: newSession.createdAt } },
          {
            createdAt: { equals: newSession.createdAt },
            id: { lt: newSession.id },
          },
        ],
      },
      data: { revokedAt: new Date() },
    });
  });

  await writeLog({
    type: "AUTH_SUCCESS",
    message: "Client authenticated successfully",
    meta: { licenseId: license.id, plan: license.plan },
    ip,
  });

  return Response.json({
    token: raw,
    expires_at: expiresAt.toISOString(),
    plan: license.plan,
    profile: {
      allowed_commands: CLEANING_PROFILES[license.plan] ?? CLEANING_PROFILES.PREMIUM,
    },
  });
}
