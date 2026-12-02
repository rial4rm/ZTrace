import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";

export type LogType =
  | "AUTH_SUCCESS"
  | "AUTH_FAIL"
  | "LICENSE_CREATED"
  | "LICENSE_REDEEMED"
  | "LICENSE_REVOKED"
  | "HWID_RESET"
  | "COMMAND_QUEUED"
  | "COMMAND_RESULT"
  | "DOWNLOAD"
  | "TOKEN_GENERATED"
  | "TOKEN_REVOKED";

interface WriteLogOptions {
  type:     LogType;
  message:  string;
  userId?:  string;
  meta?:    Prisma.InputJsonValue;
  ip?:      string;
}

export async function writeLog(opts: WriteLogOptions): Promise<void> {
  try {
    await db.log.create({
      data: {
        type:    opts.type,
        message: opts.message,
        userId:  opts.userId,
        ip:      opts.ip,
        meta:    opts.meta,
      },
    });
  } catch {
    // log write failures should never crash the main request
  }

  // Best-effort Discord webhook mirror. Failures must never break requests.
  try {
    await sendDiscordLog(opts);
  } catch {
    // no-op
  }
}

export function getClientIp(request: NextRequest): string | undefined {
  const headers = request.headers;

  // Prefer CDN/origin-preserved real-client headers when available.
  const directCandidates = [
    headers.get("cf-connecting-ip"),
    headers.get("true-client-ip"),
    headers.get("x-client-ip"),
  ];
  for (const raw of directCandidates) {
    const parsed = parseFirstIp(raw);
    if (parsed) return parsed;
  }

  // Parse proxy chains and prefer first public IP if present.
  const forwarded = headers.get("x-forwarded-for");
  const parsedForwarded = parseForwardedIps(forwarded);
  const publicForwarded = parsedForwarded.find((ip) => isPublicIp(ip));
  if (publicForwarded) return publicForwarded;
  if (parsedForwarded.length > 0) return parsedForwarded[0];

  return (
    parseFirstIp(headers.get("x-real-ip")) ??
    parseFirstIp(headers.get("x-forwarded")) ??
    undefined
  );
}

const WEBHOOK_TIMEOUT_MS = 4000;

const LOG_COLORS: Record<LogType, number> = {
  AUTH_SUCCESS:    0x3ba55d,
  AUTH_FAIL:       0xed4245,
  LICENSE_CREATED: 0x57f287,
  LICENSE_REDEEMED:0x3498db,
  LICENSE_REVOKED: 0xed4245,
  HWID_RESET:      0xf1c40f,
  COMMAND_QUEUED:  0x5865f2,
  COMMAND_RESULT:  0x9b59b6,
  DOWNLOAD:        0x1abc9c,
  TOKEN_GENERATED: 0x2ecc71,
  TOKEN_REVOKED:   0xe67e22,
};

type LogCategory = "auth" | "license" | "command" | "download" | "token";

const LOG_CATEGORY_BY_TYPE: Record<LogType, LogCategory> = {
  AUTH_SUCCESS: "auth",
  AUTH_FAIL: "auth",
  LICENSE_CREATED: "license",
  LICENSE_REDEEMED: "license",
  LICENSE_REVOKED: "license",
  HWID_RESET: "license",
  COMMAND_QUEUED: "command",
  COMMAND_RESULT: "command",
  DOWNLOAD: "download",
  TOKEN_GENERATED: "token",
  TOKEN_REVOKED: "token",
};

function resolveWebhookUrl(type: LogType): string | undefined {
  const category = LOG_CATEGORY_BY_TYPE[type];
  const byCategory = {
    auth: process.env.DISCORD_LOG_WEBHOOK_AUTH,
    license: process.env.DISCORD_LOG_WEBHOOK_LICENSE,
    command: process.env.DISCORD_LOG_WEBHOOK_COMMAND,
    download: process.env.DISCORD_LOG_WEBHOOK_DOWNLOAD,
    token: process.env.DISCORD_LOG_WEBHOOK_TOKEN,
  }[category];

  // Backward compatibility + catch-all
  const fallback =
    process.env.DISCORD_LOG_WEBHOOK_DEFAULT ??
    process.env.DISCORD_LOG_WEBHOOK_URL;

  const selected = byCategory?.trim() || fallback?.trim();
  return selected || undefined;
}

async function sendDiscordLog(opts: WriteLogOptions): Promise<void> {
  const webhookUrl = resolveWebhookUrl(opts.type);
  if (!webhookUrl) return;

  const contentBlocks = [
    `## ${opts.type}`,
    "",
    `**Message**`,
    "```md",
    cleanForDiscord(opts.message || "No message"),
    "```",
  ];

  if (opts.userId || opts.ip) {
    contentBlocks.push(
      "",
      "**Context**",
      `- User: \`${cleanForDiscord(opts.userId || "n/a")}\``,
      `- IP: \`${cleanForDiscord(opts.ip || "n/a")}\``
    );
  }

  const description = truncate(contentBlocks.join("\n"), 3800);
  const embed: {
    title: string;
    description: string;
    color: number;
    timestamp: string;
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
  } = {
    title: `ZeroTrace Log • ${opts.type}`,
    description,
    color: LOG_COLORS[opts.type] ?? 0x3b976c,
    timestamp: new Date().toISOString(),
  };

  if (opts.meta !== undefined && opts.meta !== null) {
    const metaJson = stringifyMeta(opts.meta);
    if (metaJson) {
      embed.fields = [
        {
          name: "Meta",
          value: `\`\`\`json\n${truncate(metaJson, 950)}\n\`\`\``,
        },
      ];
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "ZeroTrace Logs",
        embeds: [embed],
      }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

function stringifyMeta(meta: Prisma.InputJsonValue): string {
  try {
    return JSON.stringify(meta, null, 2);
  } catch {
    return "";
  }
}

function cleanForDiscord(value: string): string {
  // Prevent mention abuse and keep markdown readable.
  return value.replace(/@/g, "@\u200b");
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max - 15) + "... (trimmed)";
}

function parseForwardedIps(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((v) => normalizeIpToken(v))
    .filter((v): v is string => !!v);
}

function parseFirstIp(value: string | null): string | undefined {
  if (!value) return undefined;
  const first = value.split(",")[0];
  return normalizeIpToken(first) ?? undefined;
}

function normalizeIpToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let token = raw.trim();
  if (!token) return null;

  // RFC 7239 Forwarded format example: for=203.0.113.43
  if (token.toLowerCase().startsWith("for=")) {
    token = token.slice(4).trim();
  }

  // Remove wrapping quotes.
  token = token.replace(/^"+|"+$/g, "");

  // [IPv6]:port
  const bracketed = token.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketed) token = bracketed[1];
  else {
    // IPv4:port
    const ipv4Port = token.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
    if (ipv4Port) token = ipv4Port[1];
  }

  // Strip IPv6 zone id if present (fe80::1%eth0 -> fe80::1)
  const zoneIndex = token.indexOf("%");
  if (zoneIndex > 0) token = token.slice(0, zoneIndex);

  // Reject obvious non-IP placeholders.
  const lower = token.toLowerCase();
  if (lower === "unknown" || lower === "none" || lower === "null") return null;

  return token;
}

function isPublicIp(ip: string): boolean {
  // Basic IPv4 private/reserved screening.
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) {
    const parts = ip.split(".").map((n) => parseInt(n, 10));
    if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;

    const [a, b] = parts;
    if (a === 10) return false;
    if (a === 127) return false;
    if (a === 0) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a >= 224) return false; // multicast/reserved
    return true;
  }

  // Basic IPv6 private/local screening.
  const l = ip.toLowerCase();
  if (l === "::1") return false;
  if (l.startsWith("fc") || l.startsWith("fd")) return false; // unique local
  if (l.startsWith("fe80")) return false; // link-local
  return true;
}
