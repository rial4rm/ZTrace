import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireConfigAccess } from "@/lib/config-access";

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(1000).optional().nullable(),
  payload: z.unknown(),
  isShared: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const authz = await requireConfigAccess();
  if (authz.error) return authz.error;
  const access = authz.access!;

  const scope = request.nextUrl.searchParams.get("scope") ?? "mine";
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  const where =
    scope === "shared"
      ? { isShared: true }
      : scope === "all" && access.role === "ADMIN"
        ? {}
        : { createdBy: access.userId };

  const configModel = (db as unknown as {
    configPayload: { findMany: (args: object) => Promise<unknown[]>; create: (args: object) => Promise<unknown> };
  }).configPayload;
  const configs = await configModel.findMany({
    where: {
      ...where,
      ...(q ? { name: { contains: q } } : {}),
    },
    include: {
      creator: { select: { id: true, username: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  return Response.json({ configs });
}

export async function POST(request: NextRequest) {
  const authz = await requireConfigAccess();
  if (authz.error) return authz.error;
  const access = authz.access!;

  let body: unknown;
  try { body = await request.json(); }
  catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", issues: parsed.error.flatten() }, { status: 422 });
  }

  const configModel = (db as unknown as {
    configPayload: { create: (args: object) => Promise<unknown> };
  }).configPayload;
  const config = await configModel.create({
    data: {
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      payload: parsed.data.payload as Prisma.InputJsonValue,
      isShared: parsed.data.isShared ?? false,
      createdBy: access.userId,
    },
    include: {
      creator: { select: { id: true, username: true } },
    },
  });

  return Response.json({ config }, { status: 201 });
}
