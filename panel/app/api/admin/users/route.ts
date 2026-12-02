// GET /api/admin/users  — list all users (paginated, searchable)

import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const sp     = request.nextUrl.searchParams;
  const page   = Math.max(1, parseInt(sp.get("page") ?? "1"));
  const limit  = Math.min(100, Math.max(1, parseInt(sp.get("limit") ?? "20")));
  const search = sp.get("q")?.trim() ?? "";

  const where = search
    ? { username: { contains: search } }
    : {};

  const [users, total] = await Promise.all([
    db.user.findMany({
      where,
      select: {
        id: true,
        username: true,
        discordId: true,
        avatar: true,
        role: true,
        createdAt: true,
        _count: { select: { licenses: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.user.count({ where }),
  ]);

  return Response.json({ users, total, page, limit, totalPages: Math.ceil(total / limit) });
}
