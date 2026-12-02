// GET /api/admin/logs — list system logs (paginated)

import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const sp     = request.nextUrl.searchParams;
  const page   = Math.max(1, parseInt(sp.get("page") ?? "1"));
  const limit  = Math.min(200, Math.max(1, parseInt(sp.get("limit") ?? "50")));
  const search = sp.get("q")?.trim() ?? "";
  const type   = sp.get("type") ?? undefined;
  const userId = sp.get("userId") ?? undefined;

  const where = {
    ...(type   ? { type:    type   as never } : {}),
    ...(userId ? { userId               } : {}),
    ...(search ? { message: { contains: search } } : {}),
  };

  const [logs, total] = await Promise.all([
    db.log.findMany({
      where,
      include: { user: { select: { username: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.log.count({ where }),
  ]);

  return Response.json({ logs, total, page, limit, totalPages: Math.ceil(total / limit) });
}
