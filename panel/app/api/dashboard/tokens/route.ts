// POST /api/dashboard/tokens — generate a short-lived download token for the authenticated user

import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { generateDownloadToken } from "@/lib/tokens";

export async function POST(_request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  // This generates a generic token; the actual per-license token is generated in the dashboard page
  const token = generateDownloadToken({
    licenseId: "dashboard",
    userId:    session.user.id,
  });

  return Response.json({ token });
}
