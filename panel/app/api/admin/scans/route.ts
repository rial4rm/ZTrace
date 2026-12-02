// GET /api/admin/scans?licenseId=&type=&limit=50
// List scans (admin only)
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { db } from "@/lib/db";

export async function GET(request: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;

  const { searchParams } = new URL(request.url);
  const licenseId = searchParams.get("licenseId") ?? undefined;
  const type = searchParams.get("type") ?? undefined;
  const limit = Math.min(Math.max(parseInt(searchParams.get("limit") ?? "50"), 1), 200);

  const scans = await db.scan.findMany({
    where: {
      ...(licenseId ? { licenseId } : {}),
      ...(type ? { type } : {}),
    },
    select: {
      id: true,
      licenseId: true,
      type: true,
      summary: true,
      countsJson: true,
      startedAt: true,
      completedAt: true,
    },
    orderBy: { startedAt: "desc" },
    take: limit,
  });

  return Response.json({ scans });
}

