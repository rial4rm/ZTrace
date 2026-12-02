// PATCH /api/admin/versions/:id/current — set this version as current

import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";

type Params = { params: Promise<{ id: string }> };

async function setCurrentVersion({ params }: Params) {
  const { error } = await requireAdmin();
  if (error) return error;

  const { id } = await params;

  const version = await db.version.findUnique({ where: { id } });
  if (!version) return Response.json({ error: "Not found" }, { status: 404 });

  // Unset all current, then set this one
  await db.$transaction([
    db.version.updateMany({ where: { isCurrent: true }, data: { isCurrent: false } }),
    db.version.update({ where: { id }, data: { isCurrent: true } }),
  ]);

  return Response.json({ ok: true, currentVersion: version.version });
}

export async function PATCH(_: NextRequest, ctx: Params) {
  return setCurrentVersion(ctx);
}

// Backward compatibility for older clients still using POST.
export async function POST(_: NextRequest, ctx: Params) {
  return setCurrentVersion(ctx);
}
