// POST /api/admin/versions — upload a new client version

import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const form = await request.formData().catch(() => null);
  if (!form) return Response.json({ error: "Invalid form data" }, { status: 400 });

  const version = form.get("version");
  const file    = form.get("file");

  if (typeof version !== "string" || !version.trim()) {
    return Response.json({ error: "version is required" }, { status: 422 });
  }
  if (!(file instanceof Blob)) {
    return Response.json({ error: "file is required" }, { status: 422 });
  }

  const buffer   = Buffer.from(await file.arrayBuffer());
  const fileHash = createHash("sha256").update(buffer).digest("hex");

  // Save to uploads directory
  const uploadDir = process.env.UPLOAD_DIR ?? path.join(process.cwd(), "uploads");
  await fs.mkdir(uploadDir, { recursive: true });
  const filename  = `${version.trim().replace(/[^a-zA-Z0-9._-]/g, "_")}_${Date.now()}.exe`;
  const filePath  = path.join(uploadDir, filename);
  await fs.writeFile(filePath, buffer);

  const ver = await db.version.create({
    data: {
      version:    version.trim(),
      fileHash,
      filePath:   filename, // store just the filename, not the full path
      isCurrent:  false,
      uploadedBy: auth.session.userId,
    },
  });

  return Response.json({ version: ver }, { status: 201 });
}
