import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireConfigAccess } from "@/lib/config-access";
import { writeLog, getClientIp } from "@/lib/logger";
import { isClientOnline } from "@/lib/client-presence";

const CLIENT_ONLINE_WINDOW_MS = 30_000;

const RUNNABLE_COMMANDS = new Set<string>([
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
  "WIPE_MEMORY_RAW", "CLEAN_ALL",
]);

const payloadSchema = z.object({
  actions: z.array(
    z.object({
      type: z.string().min(1),
      order: z.number().int().positive().optional(),
    })
  ).min(1),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authz = await requireConfigAccess();
  if (authz.error) return authz.error;
  const access = authz.access!;

  const { id } = await params;
  const configModel = (db as unknown as {
    configPayload: { findUnique: (args: { where: { id: string } }) => Promise<{ id: string; name: string; createdBy: string; isShared: boolean; payload: unknown } | null> };
  }).configPayload;
  const config = await configModel.findUnique({ where: { id } });
  if (!config) return Response.json({ error: "Config not found" }, { status: 404 });
  if (!config.isShared && config.createdBy !== access.userId) {
    return Response.json({ error: "You cannot run this private config" }, { status: 403 });
  }

  const license = await db.license.findFirst({
    where: {
      userId: access.userId,
      status: "ACTIVE",
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    select: {
      id: true,
      plan: true,
      hwidLocked: true,
      hwidBinding: { select: { lastSeenAt: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!license) {
    return Response.json({ error: "No active license found for this account" }, { status: 400 });
  }

  const activeClientSession = await db.token.findFirst({
    where: {
      licenseId: license.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      label: "client-session",
    },
    select: { id: true },
    orderBy: { createdAt: "desc" },
  });
  if (!activeClientSession) {
    return Response.json(
      { error: "Client is offline. Connect the client first, then run config." },
      { status: 409 }
    );
  }

  const onlineByMemory = isClientOnline(license.id, CLIENT_ONLINE_WINDOW_MS);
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

  const parsed = payloadSchema.safeParse(config.payload);
  if (!parsed.success) {
    return Response.json({ error: "Config payload is invalid for execution" }, { status: 422 });
  }

  const ordered = [...parsed.data.actions]
    .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999))
    .slice(0, parsed.data.actions.length);

  const runnable = ordered.filter((a) => RUNNABLE_COMMANDS.has(a.type));
  if (runnable.length === 0) {
    return Response.json({ error: "No runnable actions in this config" }, { status: 422 });
  }
  if (runnable.some((a) => a.type === "WIPE_MEMORY_RAW")) {
    return Response.json(
      { error: "WIPE_MEMORY_RAW is not supported in config execution yet." },
      { status: 422 }
    );
  }

  const now = Date.now();
  const created = await db.$transaction(
    runnable.map((action, idx) => {
      const queuedAt = new Date(now + idx * 500);
      const payload: Prisma.InputJsonObject = {
        configId: config.id,
        order: idx + 1,
        total: runnable.length,
      };
      return db.command.create({
        data: {
          licenseId: license.id,
          type: action.type as never,
          status: "PENDING",
          queuedBy: access.userId,
          payload,
          queuedAt,
        },
      });
    })
  );

  await writeLog({
    type: "COMMAND_QUEUED",
    userId: access.userId,
    message: `Ran config "${config.name}" (${created.length} action(s))`,
    meta: { configId: config.id, licenseId: license.id, queued: created.length },
    ip: getClientIp(request),
  });

  return Response.json({
    message: "Config execution queued",
    queued: created.length,
    licenseId: license.id,
  });
}
