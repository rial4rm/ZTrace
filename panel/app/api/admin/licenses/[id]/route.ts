// GET    /api/admin/licenses/:id  — get license detail
// PATCH  /api/admin/licenses/:id  — revoke or reassign
// DELETE /api/admin/licenses/:id  — hard delete (use sparingly)

import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { writeLog, getClientIp } from "@/lib/logger";

type Params = { params: Promise<{ id: string }> };

export async function GET(_: NextRequest, { params }: Params) {
  const { error } = await requireAdmin();
  if (error) return error;

  const { id } = await params;
  const license = await db.license.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, username: true, avatar: true, discordId: true } },
      hwidBinding: true,
      tokens: { select: { id: true, label: true, expiresAt: true, revokedAt: true, createdAt: true } },
      commands: { orderBy: { queuedAt: "desc" }, take: 20 },
      downloads: { orderBy: { downloadedAt: "desc" }, take: 10 },
    },
  });

  if (!license) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(license);
}

const patchSchema = z.object({
  action: z.enum(["revoke", "activate", "assign", "hwid_reset"]),
  userId: z.string().optional(), // for "assign"
});

export async function PATCH(request: NextRequest, { params }: Params) {
  const { session, error } = await requireAdmin();
  if (error) return error;

  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed" }, { status: 422 });
  }

  const license = await db.license.findUnique({ where: { id } });
  if (!license) return Response.json({ error: "Not found" }, { status: 404 });

  const { action, userId } = parsed.data;
  const ip = getClientIp(request);

  switch (action) {
    case "revoke": {
      await db.license.update({ where: { id }, data: { status: "REVOKED" } });
      // Also revoke all active tokens for this license
      await db.token.updateMany({
        where: { licenseId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeLog({
        type: "LICENSE_REVOKED",
        userId: session.userId,
        message: `License ${license.key.slice(0, 4)}-****-****-**** revoked`,
        meta: { licenseId: id },
        ip,
      });
      return Response.json({ ok: true, status: "REVOKED" });
    }

    case "activate": {
      await db.license.update({ where: { id }, data: { status: "ACTIVE" } });
      return Response.json({ ok: true, status: "ACTIVE" });
    }

    case "assign": {
      if (!userId) return Response.json({ error: "userId required for assign" }, { status: 422 });
      const user = await db.user.findUnique({ where: { id: userId } });
      if (!user) return Response.json({ error: "User not found" }, { status: 404 });
      await db.license.update({ where: { id }, data: { userId } });
      return Response.json({ ok: true });
    }

    case "hwid_reset": {
      await db.hwidBinding.deleteMany({ where: { licenseId: id } });
      await writeLog({
        type: "HWID_RESET",
        userId: session.userId,
        message: `HWID reset for license ${license.key.slice(0, 4)}-****`,
        meta: { licenseId: id },
        ip,
      });
      return Response.json({ ok: true, message: "HWID binding cleared" });
    }
  }
}

export async function DELETE(_: NextRequest, { params }: Params) {
  const { session, error } = await requireAdmin();
  if (error) return error;

  const { id } = await params;
  const license = await db.license.findUnique({ where: { id } });
  if (!license) return Response.json({ error: "Not found" }, { status: 404 });

  await db.$transaction(async (tx) => {
    // downloads relation is not configured with onDelete: Cascade
    await tx.download.deleteMany({ where: { licenseId: id } });
    await tx.hwidBinding.deleteMany({ where: { licenseId: id } });
    await tx.token.deleteMany({ where: { licenseId: id } });
    await tx.command.deleteMany({ where: { licenseId: id } });
    await tx.license.delete({ where: { id } });
  });

  await writeLog({
    type: "LICENSE_REVOKED",
    userId: session.userId,
    message: `License ${license.key.slice(0, 4)}-****-****-**** deleted`,
    meta: { licenseId: id },
  });

  return Response.json({ ok: true, message: "License deleted" });
}
