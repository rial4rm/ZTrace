// GET  /api/admin/licenses — list licenses (paginated, searchable)
// POST /api/admin/licenses — create a new license

import { NextRequest } from "next/server";
import { z } from "zod";
import { Plan } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { writeLog } from "@/lib/logger";

function generateLicenseKey(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const segment = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  return `${segment()}-${segment()}-${segment()}-${segment()}`;
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const sp     = request.nextUrl.searchParams;
  const page   = Math.max(1, parseInt(sp.get("page") ?? "1"));
  const limit  = Math.min(100, Math.max(1, parseInt(sp.get("limit") ?? "25")));
  const search = sp.get("q")?.trim() ?? "";
  const status = sp.get("status") ?? undefined;
  const plan   = sp.get("plan")   ?? undefined;

  const where = {
    ...(search ? { key: { contains: search } } : {}),
    ...(status ? { status: status as never } : {}),
    ...(plan   ? { plan:   plan   as never } : {}),
  };

  const [licenses, total] = await Promise.all([
    db.license.findMany({
      where,
      include: {
        user: { select: { username: true, discordId: true, avatar: true } },
        hwidBinding: { select: { hwidHash: true, lastSeenAt: true } },
        _count: { select: { commands: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.license.count({ where }),
  ]);

  return Response.json({ licenses, total, page, limit, totalPages: Math.ceil(total / limit) });
}

const createSchema = z.object({
  count: z.number().int().min(1).max(100).optional(),
  plan: z.nativeEnum(Plan),
  expiresAt: z.string().datetime().optional().nullable(),
  userId:    z.string().optional().nullable(),
  hwidLocked: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  let body: unknown;
  try { body = await request.json(); }
  catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Validation failed", issues: parsed.error.flatten() }, { status: 422 });

  const count = parsed.data.count ?? 1;
  const expiresAt = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null;
  const keys: string[] = [];

  for (let i = 0; i < count; i += 1) {
    const key = generateLicenseKey();
    await db.license.create({
      data: {
        key,
        plan: parsed.data.plan,
        expiresAt,
        userId: parsed.data.userId ?? null,
        hwidLocked: parsed.data.hwidLocked ?? true,
        status: "ACTIVE",
        createdBy: auth.session.userId,
      },
    });
    keys.push(key);
  }

  await writeLog({
    type: "LICENSE_CREATED",
    message: `${count} license(s) created (${parsed.data.plan})`,
    userId: auth.session.userId,
  });

  return Response.json({ created: count, keys }, { status: 201 });
}
