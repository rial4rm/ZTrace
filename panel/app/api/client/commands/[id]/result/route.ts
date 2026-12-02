// POST /api/client/commands/:id/result
// Agent reports the result of a command execution.
// Authorization: Bearer <client_token>
//
// Body: { success: boolean, output: string }

import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { validateClientToken } from "@/lib/client-auth";
import { sanitizeOutput } from "@/lib/utils";
import { writeLog, getClientIp } from "@/lib/logger";

const bodySchema = z.object({
  success: z.boolean(),
  // output is untrusted client data — sanitized before storage
  output: z.string().max(8192).optional().default(""),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // ── Auth ───────────────────────────────────────────────────────────────────
  const validated = await validateClientToken(request);
  if (!validated) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  // ── Parse body ─────────────────────────────────────────────────────────────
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

  // ── Verify command belongs to this license ─────────────────────────────────
  const command = await db.command.findFirst({
    where: {
      id,
      licenseId: validated.licenseId,
      status: "EXECUTING",
    },
  });

  if (!command) {
    return Response.json({ error: "Command not found" }, { status: 404 });
  }

  // ── Sanitize output before storing — NEVER render raw output as HTML ───────
  const safeOutput = sanitizeOutput(parsed.data.output);

  await db.command.update({
    where: { id },
    data: {
      status: parsed.data.success ? "COMPLETED" : "FAILED",
      output: safeOutput,
      completedAt: new Date(),
    },
  });

  await writeLog({
    type: "COMMAND_RESULT",
    message: `Command ${command.type} ${parsed.data.success ? "completed" : "failed"}`,
    meta: {
      commandId: id,
      licenseId: validated.licenseId,
      type: command.type,
      success: parsed.data.success,
    },
    ip: getClientIp(request),
  });

  return Response.json({ ok: true });
}
