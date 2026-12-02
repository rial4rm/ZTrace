// GET /api/download?token=<signed_token>
// Token-gated binary download endpoint.
// Token is short-lived (10 min, HMAC-SHA256). No single-use enforcement here (rate-limit covers it).
// Path traversal protection: path.basename() applied before reading file.

import { NextRequest } from "next/server";
import path from "path";
import fs from "fs/promises";
import { db } from "@/lib/db";
import { hashToken, verifyDownloadToken } from "@/lib/tokens";
import { downloadLimiter, checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { writeLog, getClientIp } from "@/lib/logger";

export async function GET(request: NextRequest) {
  const ip = getClientIp(request);
  const { searchParams } = request.nextUrl;
  const token = searchParams.get("token");

  if (!token) {
    return Response.json({ error: "Missing token" }, { status: 400 });
  }

  // ── Verify signed token ────────────────────────────────────────────────────
  let payload: ReturnType<typeof verifyDownloadToken>;
  try {
    payload = verifyDownloadToken(token);
  } catch {
    return Response.json({ error: "Invalid or expired token" }, { status: 401 });
  }

  // One-time flow hardening:
  // once a download token has been exchanged for a client session (jti marker exists),
  // we no longer allow binary downloads with the same token.
  const jtiMarkerHash = hashToken("download-jti:" + payload.jti);
  const usedByExchange = await db.token.findUnique({
    where: { tokenHash: jtiMarkerHash },
    select: { id: true },
  });
  if (usedByExchange) {
    return Response.json({ error: "Download token already used" }, { status: 401 });
  }

  // ── Rate limit per license ─────────────────────────────────────────────────
  const rl = await checkRateLimit(downloadLimiter, `dl:${payload.licenseId}`);
  if (rl && !rl.success) return rateLimitResponse(rl.reset);

  // ── Validate license is still active ──────────────────────────────────────
  const license = await db.license.findUnique({
    where: { id: payload.licenseId },
    select: { id: true, status: true, expiresAt: true },
  });

  if (!license || license.status !== "ACTIVE") {
    return Response.json({ error: "License is not active" }, { status: 403 });
  }
  if (license.expiresAt && license.expiresAt < new Date()) {
    return Response.json({ error: "License has expired" }, { status: 403 });
  }

  // ── Get current version ────────────────────────────────────────────────────
  const version = await db.version.findFirst({ where: { isCurrent: true } });

  if (!version) {
    return Response.json({ error: "No release available" }, { status: 503 });
  }

  // ── Build safe file path — path traversal prevention ──────────────────────
  const uploadDir    = process.env.UPLOAD_DIR ?? path.join(process.cwd(), "uploads");
  const safeFilename = path.basename(version.filePath);
  const absolutePath = path.resolve(uploadDir, safeFilename);

  if (!absolutePath.startsWith(path.resolve(uploadDir))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  // ── Read file ──────────────────────────────────────────────────────────────
  let fileBuffer: Buffer;
  try {
    fileBuffer = await fs.readFile(absolutePath);
  } catch {
    return Response.json({ error: "File not found" }, { status: 404 });
  }

  // ── Log download ───────────────────────────────────────────────────────────
  await db.download.create({
    data: {
      licenseId: payload.licenseId,
      versionId: version.id,
      ip:        ip ?? "unknown",
      userAgent: request.headers.get("user-agent") ?? undefined,
    },
  });

  await writeLog({
    type:    "DOWNLOAD",
    userId:  payload.userId,
    message: `Downloaded version ${version.version}`,
    meta:    { licenseId: payload.licenseId, version: version.version, fileHash: version.fileHash },
    ip,
  });

  return new Response(new Uint8Array(fileBuffer), {
    headers: {
      "Content-Type":        "application/octet-stream",
      "Content-Disposition": `attachment; filename="ZeroTrace.exe"`,
      "Content-Length":      String(fileBuffer.length),
      "X-File-Hash":         version.fileHash,
      "Cache-Control":       "no-store",
    },
  });
}
