import { NextRequest } from "next/server";
import { z } from "zod";
import { CommandType, Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getClientIp, writeLog } from "@/lib/logger";
import { isClientOnline } from "@/lib/client-presence";
import { wipeMemoryRawPayloadSchema } from "@/lib/wipe-memory-raw";

const CLIENT_ONLINE_WINDOW_MS = 30_000;
const COMMAND_TYPE_VALUES = new Set<string>(Object.values(CommandType));

const SIMPLE_COMMANDS = [
  "CLEAN_TEMP", "CLEAN_PREFETCH", "CLEAN_CRASHDUMPS", "CLEAN_RECENT_DOCS",
  "CLEAN_AUTO_DESTINATIONS", "CLEAN_JUMPLIST", "CLEAN_BROWSER_CACHE",
  "CLEAN_BROWSER_DATA", "CLEAN_BROWSER_HISTORY", "CLEAN_STEAM", "CLEAN_DEFENDER",
  "CLEAN_NVIDIA_TS", "CLEAN_AMCACHE", "CLEAN_RECENT_FILE_CACHE", "CLEAN_THUMBNAIL_CACHE",
  "CLEAN_ICON_CACHE", "CLEAN_TIMELINE", "CLEAN_WINDOWS_SEARCH", "CLEAN_RAC",
  "CLEAN_WMI_LOGS", "CLEAN_ETL_LOGS", "CLEAN_AUTOLOGGER", "CLEAN_NIRSOFT", "CLEAN_OSFORENSICS",
  "CLEAN_REGISTRY", "CLEAN_USER_ASSIST", "CLEAN_EXTENDED_REGISTRY", "CLEAN_SHELL_BAGS",
  "CLEAN_MORE_REGISTRY", "CLEAN_MRU_ALL", "CLEAN_RUNMRU", "CLEAN_FORM_HISTORY",
  "CLEAN_INSTALLED_PROGRAMS", "CLEAN_USB_HISTORY", "CLEAN_USB_KEYS", "CLEAN_APP_HISTORY",
  "CLEAN_SHIMCACHE", "CLEAN_APP_COMPAT", "CLEAN_IE_URLS", "CLEAN_SPP", "CLEAN_NVIDIA_REGISTRY", "CLEAN_ROBLOX_REGISTRY",
  "CLEAN_EVENTLOGS",
  "DROP_EVENTS",
  "CLEAN_NETWORK_STATS", "CLEAN_MOUNTED_DEVICES", "CLEAN_USN_JOURNAL",
  "CLEAN_DNS", "CLEAN_GC", "CLEAN_CLIPBOARD", "CLEAN_OVERWRITE_MEMORY",
  "CLEAN_MEMORY", "CLEAN_MEM_9Z", "CLEAN_MEM_SKRIPT", "CLEAN_MEM_HX",
  "CLEAN_MEM_SUSANO", "CLEAN_MEM_TZ", "CLEAN_MEM_MACHO", "CLEAN_MEM_ROBLOX", "CLEAN_MEM_EULEN", "CLEAN_MEM_GOSTH", "CLEAN_MEM_KEYSER", "CLEAN_MEM_REDENGINE",
  "CLEAN_ALL",
] as const;

const SCAN_COMMANDS = [
  "SCAN_UNIFIED",
] as const;

const bodySchema = z.discriminatedUnion("type", [
  z.object({
    licenseId: z.string().cuid(),
    type: z.enum(SIMPLE_COMMANDS),
  }),
  z.object({
    licenseId: z.string().cuid(),
    type: z.enum(SCAN_COMMANDS),
  }),
  z.object({
    licenseId: z.string().cuid(),
    type: z.literal("WIPE_MEMORY_RAW"),
    payload: wipeMemoryRawPayloadSchema,
  }),
]);

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const licenseId = searchParams.get("licenseId") ?? undefined;
  const limit = Math.min(Math.max(parseInt(searchParams.get("limit") ?? "50"), 1), 100);

  // Users can only see command history for their own licenses.
  const ownLicenses = await db.license.findMany({
    where: { userId: session.user.id },
    select: { id: true },
  });
  const ownLicenseIds = ownLicenses.map((l) => l.id);

  if (licenseId && !ownLicenseIds.includes(licenseId)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const commands = await db.command.findMany({
    where: {
      licenseId: licenseId ?? { in: ownLicenseIds },
    },
    select: {
      id: true,
      type: true,
      status: true,
      output: true,
      queuedAt: true,
      executingAt: true,
      completedAt: true,
      queuedBy: true,
    },
    orderBy: { queuedAt: "desc" },
    take: limit,
  });

  return Response.json({ commands });
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", issues: parsed.error.flatten() }, { status: 422 });
  }

  const license = await db.license.findUnique({
    where: { id: parsed.data.licenseId },
    select: {
      id: true,
      status: true,
      userId: true,
      hwidLocked: true,
      hwidBinding: { select: { lastSeenAt: true } },
    },
  });
  if (!license) return Response.json({ error: "License not found" }, { status: 404 });
  if (license.userId !== session.user.id) return Response.json({ error: "Forbidden" }, { status: 403 });
  if (license.status !== "ACTIVE") return Response.json({ error: "License is not active" }, { status: 400 });

  // Require an active client session before queueing commands.
  // "Connected" here means an unrevoked, unexpired client-session token exists.
  const activeClientSession = await db.token.findFirst({
    where: {
      licenseId: parsed.data.licenseId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      label: "client-session",
    },
    select: { id: true, expiresAt: true },
    orderBy: { createdAt: "desc" },
  });
  if (!activeClientSession) {
    return Response.json(
      { error: "Client is offline. Connect the client first, then queue commands." },
      { status: 409 }
    );
  }

  // Stronger online check: in-memory heartbeat + DB fallback (for multi-instance).
  const onlineByMemory = isClientOnline(parsed.data.licenseId, CLIENT_ONLINE_WINDOW_MS);
  const onlineByDb =
    !!license.hwidLocked &&
    !!license.hwidBinding?.lastSeenAt &&
    Date.now() - new Date(license.hwidBinding.lastSeenAt).getTime() <= CLIENT_ONLINE_WINDOW_MS;
  if (!onlineByMemory && !onlineByDb) {
    return Response.json(
      { error: "Client is offline (no recent heartbeat). Make sure the client is running and polling." },
      { status: 409 }
    );
  }

  let jsonPayload: Prisma.InputJsonObject | undefined = undefined;
  if (parsed.data.type === "WIPE_MEMORY_RAW") {
    if ("search" in parsed.data.payload) {
      const { search, process, pid } = parsed.data.payload;
      jsonPayload = {
        search,
        process,
        ...(pid != null && pid > 0 ? { pid } : {}),
      } as Prisma.InputJsonObject;
    } else {
      const { process, address, length, pid } = parsed.data.payload;
      const normAddress = address.toLowerCase().startsWith("0x")
        ? address.toLowerCase()
        : "0x" + address.toLowerCase();
      jsonPayload = {
        process,
        address: normAddress,
        length,
        ...(pid != null && pid > 0 ? { pid } : {}),
      } as Prisma.InputJsonObject;
    }
  }

  if (!COMMAND_TYPE_VALUES.has(parsed.data.type)) {
    return Response.json(
      { error: "Server enum is out of sync (missing command type). Regenerate/apply Prisma schema." },
      { status: 500 }
    );
  }

  let command;
  try {
    command = await db.command.create({
      data: {
        licenseId: parsed.data.licenseId,
        type: parsed.data.type as CommandType,
        payload: jsonPayload,
        status: "PENDING",
        queuedBy: session.user.id,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      return Response.json(
        {
          error:
            "Failed to queue command. Database schema may be outdated (run Prisma migration/db push for WIPE_MEMORY_RAW).",
          code: error.code,
        },
        { status: 500 }
      );
    }
    if (error instanceof Prisma.PrismaClientUnknownRequestError) {
      return Response.json(
        {
          error:
            "Failed to queue command due to Prisma runtime error. Check CommandType enum sync and regenerate Prisma client.",
        },
        { status: 500 }
      );
    }
    throw error;
  }

  await writeLog({
    type: "COMMAND_QUEUED",
    userId: session.user.id,
    message: `Queued ${parsed.data.type} for own license ${parsed.data.licenseId}`,
    meta: { commandId: command.id, type: parsed.data.type },
    ip: getClientIp(request),
  });

  return Response.json(command, { status: 201 });
}
