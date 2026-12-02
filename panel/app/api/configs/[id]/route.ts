import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireConfigAccess } from "@/lib/config-access";

const patchSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  payload: z.unknown().optional(),
  isShared: z.boolean().optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authz = await requireConfigAccess();
  if (authz.error) return authz.error;
  const access = authz.access!;

  const { id } = await params;
  const configModel = (db as unknown as {
    configPayload: {
      findUnique: (args: { where: { id: string } }) => Promise<{ id: string; createdBy: string } | null>;
      update: (args: { where: { id: string }; data: { name?: string; description?: string | null; payload?: Prisma.InputJsonValue; isShared?: boolean } }) => Promise<unknown>;
      delete: (args: { where: { id: string } }) => Promise<unknown>;
    };
  }).configPayload;
  const existing = await configModel.findUnique({ where: { id } });
  if (!existing) return Response.json({ error: "Config not found" }, { status: 404 });
  if (existing.createdBy !== access.userId) {
    return Response.json({ error: "Only the owner can edit this config" }, { status: 403 });
  }

  let body: unknown;
  try { body = await request.json(); }
  catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", issues: parsed.error.flatten() }, { status: 422 });
  }

  const updateData: { name?: string; description?: string | null; payload?: Prisma.InputJsonValue; isShared?: boolean } = {};
  if (parsed.data.name !== undefined) updateData.name = parsed.data.name;
  if (parsed.data.description !== undefined) updateData.description = parsed.data.description;
  if (parsed.data.isShared !== undefined) updateData.isShared = parsed.data.isShared;
  if (parsed.data.payload !== undefined) updateData.payload = parsed.data.payload as Prisma.InputJsonValue;

  const updated = await configModel.update({
    where: { id },
    data: updateData,
  });

  return Response.json({ config: updated });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authz = await requireConfigAccess();
  if (authz.error) return authz.error;
  const access = authz.access!;

  const { id } = await params;
  const configModel = (db as unknown as {
    configPayload: {
      findUnique: (args: { where: { id: string } }) => Promise<{ id: string; createdBy: string } | null>;
      delete: (args: { where: { id: string } }) => Promise<unknown>;
    };
  }).configPayload;
  const existing = await configModel.findUnique({ where: { id } });
  if (!existing) return Response.json({ error: "Config not found" }, { status: 404 });
  if (existing.createdBy !== access.userId) {
    return Response.json({ error: "Only the owner can delete this config" }, { status: 403 });
  }

  await configModel.delete({ where: { id } });
  return Response.json({ message: "Config deleted" });
}
