// GET /api/admin/scans/:id
// Returns a scan with paginated findings (admin only)
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { db } from "@/lib/db";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireAdmin();
  if (error) return error;

  const { id } = await params;
  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") ?? undefined;
  const severity = searchParams.get("severity") ?? undefined;
  const q = searchParams.get("q")?.toLowerCase() ?? undefined;
  const page = Math.max(parseInt(searchParams.get("page") ?? "1"), 1);
  const pageSize = Math.min(Math.max(parseInt(searchParams.get("pageSize") ?? "50"), 1), 200);
  const skip = (page - 1) * pageSize;

  const scan = await db.scan.findUnique({
    where: { id },
    select: {
      id: true, licenseId: true, type: true, summary: true, countsJson: true,
      startedAt: true, completedAt: true,
    }
  });
  if (!scan) return Response.json({ error: "Not found" }, { status: 404 });

  const where = {
    scanId: id,
    ...(type ? { artifactType: type } : {}),
    ...(severity ? { severity } : {}),
    ...(q ? { artifact: { contains: q } } : {}),
  } as const;

  const [total, findings] = await Promise.all([
    db.finding.count({ where }),
    db.finding.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip, take: pageSize,
      select: { id: true, artifactType: true, artifact: true, group: true, severity: true, score: true, createdAt: true }
    })
  ]);

  return Response.json({ scan, findings, page, pageSize, total });
}

