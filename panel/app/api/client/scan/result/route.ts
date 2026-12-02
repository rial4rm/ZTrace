// POST /api/client/scan/result
// Client agent posts scanner findings.
// Auth: Bearer <client_token>
//
// Body:
// {
//   type: string,         // e.g., "FIVEM_QUICK", "ROBLOX_DEEP", "PROC_QUICK:RobloxPlayerBeta"
//   summary?: string,
//   findings: Array<{ artifactType: string, artifact: string, group: string, severity?: string, score?: number }>
// }
//
// Stores a Scan row + bulk inserts Findings (size-capped & sanitized).

import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { validateClientToken } from "@/lib/client-auth";
import { writeLog, getClientIp } from "@/lib/logger";

const findingSchema = z.object({
  artifactType: z.string().min(1).max(64),
  artifact: z.string().min(1).max(1024),
  group: z.string().min(1).max(64),
  severity: z.string().min(1).max(16).optional().default("info"),
  score: z.number().int().min(0).max(10).optional().default(1),
});

const bodySchema = z.object({
  type: z.string().min(1).max(64),
  summary: z.string().max(2048).optional(),
  findings: z.array(findingSchema).max(2000).default([]),
});

export async function POST(request: NextRequest) {
  const validated = await validateClientToken(request);
  if (!validated) return Response.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed" }, { status: 422 });
  }

  // Deduplicate client-provided findings by (artifactType|artifact|group|severity|score)
  const uniq = new Map<string, z.infer<typeof findingSchema>>();
  for (const f of parsed.data.findings) {
    const key = `${f.artifactType}|${f.artifact}|${f.group}|${f.severity}|${f.score}`;
    if (!uniq.has(key)) uniq.set(key, f);
    if (uniq.size >= 1500) break; // additional safety cap
  }

  // Compute severity counts
  const counts = { info: 0, low: 0, medium: 0, high: 0, critical: 0 } as Record<string, number>;
  for (const f of uniq.values()) {
    const sev = (f.severity ?? "info").toLowerCase();
    counts[sev] = (counts[sev] ?? 0) + 1;
  }

  const scan = await db.scan.create({
    data: {
      licenseId: validated.licenseId,
      type: parsed.data.type,
      summary: parsed.data.summary?.slice(0, 2048),
      countsJson: counts,
    },
  });

  if (uniq.size > 0) {
    const chunks = Array.from(uniq.values());
    const batchSize = 200;
    for (let i = 0; i < chunks.length; i += batchSize) {
      const slice = chunks.slice(i, i + batchSize);
      await db.finding.createMany({
        data: slice.map((f) => ({
          scanId: scan.id,
          artifactType: f.artifactType,
          artifact: f.artifact,
          group: f.group,
          severity: f.severity ?? "info",
          score: f.score ?? 1,
        })),
      });
    }
  }

  await writeLog({
    type: "COMMAND_RESULT", // reuse log type bucket for now
    message: `Scan ${parsed.data.type} stored with ${uniq.size} finding(s)`,
    meta: { scanId: scan.id, type: parsed.data.type, counts },
    ip: getClientIp(request),
  });

  return Response.json({ id: scan.id, findings: uniq.size }, { status: 201 });
}

