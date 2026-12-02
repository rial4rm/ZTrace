// POST /api/client/auth/exchange
// Exchange a signed download token + HWID for a normal client session token.
//
// Body: { download_token: string, hwid_hash: string }
// Response: { token, expires_at, plan, profile }

import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { generateClientToken, hashToken, verifyDownloadToken } from "@/lib/tokens";
import { isValidHwidHash, compareHwid } from "@/lib/hwid";
import {
  clientAuthLimiter,
  checkRateLimit,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { writeLog, getClientIp } from "@/lib/logger";

const bodySchema = z.object({
  download_token: z.string().min(10),
  hwid_hash: z.string().refine(isValidHwidHash, "Invalid HWID hash"),
});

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

  const rl = await checkRateLimit(clientAuthLimiter, ip ?? "unknown");
  if (rl && !rl.success) return rateLimitResponse(rl.reset);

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

  let payload: ReturnType<typeof verifyDownloadToken>;
  try {
    payload = verifyDownloadToken(parsed.data.download_token);
  } catch {
    return Response.json({ error: "Invalid or expired download token" }, { status: 401 });
  }

  const license = await db.license.findUnique({
    where: { id: payload.licenseId },
    include: { hwidBinding: true },
  });

  if (!license) {
    return Response.json({ error: "License not found" }, { status: 404 });
  }
  if (license.status !== "ACTIVE") {
    return Response.json({ error: "License is not active" }, { status: 403 });
  }
  if (license.expiresAt && license.expiresAt < new Date()) {
    // keep status consistent
    if (license.status === "ACTIVE") {
      await db.license.update({
        where: { id: license.id },
        data: { status: "EXPIRED" },
      });
    }
    return Response.json({ error: "License has expired" }, { status: 403 });
  }

  const hwidHash = parsed.data.hwid_hash;

  if (license.hwidLocked) {
    if (!license.hwidBinding) {
      await db.hwidBinding.create({
        data: {
          licenseId: license.id,
          hwidHash,
          lastSeenIp: ip,
        },
      });
    } else {
      if (!compareHwid(hwidHash, license.hwidBinding.hwidHash)) {
        await writeLog({
          type: "AUTH_FAIL",
          message: "HWID mismatch on download token exchange",
          meta: { licenseId: license.id },
          ip,
        });
        return Response.json({ error: "Invalid license key or HWID" }, { status: 401 });
      }
      await db.hwidBinding.update({
        where: { licenseId: license.id },
        data: { lastSeenAt: new Date(), lastSeenIp: ip },
      });
    }
  }

  const { raw, hash } = generateClientToken();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  // One-time use guard for download token exchange (replay protection).
  const markerHash = hashToken("download-jti:" + payload.jti);
  const markerExpiry = new Date(payload.exp);
  try {
    await db.$transaction(async (tx) => {
      const existing = await tx.token.findUnique({
        where: { tokenHash: markerHash },
        select: { id: true },
      });
      if (existing) throw new Error("REPLAY_DOWNLOAD_TOKEN");

      // Marker record to lock this jti from reuse.
      await tx.token.create({
        data: {
          licenseId: license.id,
          userId: license.userId ?? payload.userId ?? null,
          tokenHash: markerHash,
          label: "download-jti-marker",
          expiresAt: markerExpiry > new Date() ? markerExpiry : new Date(Date.now() + 60_000),
          revokedAt: new Date(),
        },
      });

      // Real client session token.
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
          userId: license.userId ?? payload.userId ?? null,
          tokenHash: hash,
          label: "client-session",
          expiresAt,
        },
      });

      // Concurrency hardening: if two exchanges race, keep the latest-issued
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
  } catch (err) {
    if (err instanceof Error && err.message === "REPLAY_DOWNLOAD_TOKEN")
      return Response.json({ error: "Download token already used" }, { status: 401 });
    return Response.json({ error: "Failed to issue client session" }, { status: 500 });
  }

  await writeLog({
    type: "AUTH_SUCCESS",
    message: "Client authenticated via download token exchange",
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
