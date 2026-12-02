// PATCH /api/admin/users/:id  — update role
// DELETE /api/admin/users/:id — delete user

import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { writeLog } from "@/lib/logger";

const patchSchema = z.object({
  action: z.literal("set_role"),
  role: z.enum(["USER", "ADMIN"]),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const { id } = await params;
  let body: unknown;
  try { body = await request.json(); }
  catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Validation failed" }, { status: 422 });

  const user = await db.user.findUnique({ where: { id } });
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  await db.user.update({ where: { id }, data: { role: parsed.data.role } });
  await writeLog({
    type: "AUTH_SUCCESS",
    message: `User ${user.username} role changed to ${parsed.data.role}`,
    userId: id,
  });
  return Response.json({ ok: true, message: `Role updated to ${parsed.data.role}` });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const { id } = await params;
  const user = await db.user.findUnique({ where: { id } });
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  // Cascade: logs → license bindings → tokens → commands → licenses → user
  const licenses = await db.license.findMany({ where: { userId: id }, select: { id: true } });
  const licenseIds = licenses.map((l) => l.id);

  await db.$transaction(async (tx) => {
    await tx.log.deleteMany({ where: { userId: id } });
    if (licenseIds.length > 0) {
      // downloads relation is not configured with onDelete: Cascade
      await tx.download.deleteMany({ where: { licenseId: { in: licenseIds } } });
      await tx.hwidBinding.deleteMany({ where: { licenseId: { in: licenseIds } } });
      await tx.token.deleteMany({ where: { licenseId: { in: licenseIds } } });
      await tx.command.deleteMany({ where: { licenseId: { in: licenseIds } } });
      await tx.license.deleteMany({ where: { id: { in: licenseIds } } });
    }
    await tx.user.delete({ where: { id } });
  });

  return Response.json({ ok: true, message: "User deleted" });
}
