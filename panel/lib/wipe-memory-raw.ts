import { z } from "zod";

/**
 * Categories for UI + documentation. Every allowed process appears exactly once.
 * Keep process lists in sync with Cleaner.WipeMemoryRawAllowlist (C# client).
 */
export const WIPE_MEMORY_RAW_CATEGORIES = [
  {
    id: "auth-shell",
    title: "Auth & desktop",
    blurb:
      "LSASS stores security state; Explorer / DWM own the shell — hostnames, paths, and loader names often linger here. “memory” is the generic host some tools use.",
    processes: ["dwm", "explorer", "lsass", "memory"] as const,
  },
  {
    id: "services",
    title: "Services & telemetry",
    blurb:
      "Windows services and hosts that may retain DNS-style strings, telemetry, or WMI-related text. Many run as svchost — use PID when several instances exist.",
    processes: [
      "compattelrunner",
      "ctfmon",
      "diagtrack",
      "dnscache",
      "dps",
      "pcasvc",
      "runtimebroker",
      "smartscreen",
      "svchost",
      "taskhostw",
      "wmiprvse",
    ] as const,
  },
  {
    id: "browsers",
    title: "Browsers & WebView",
    blurb:
      "Full browser engines plus msedgewebview2 (Edge WebView2 inside other apps). Expect many processes — set PID to hit the exact tab/renderer you mean.",
    processes: [
      "arc",
      "brave",
      "chrome",
      "dragon",
      "firefox",
      "iexplore",
      "librewolf",
      "msedge",
      "msedgewebview2",
      "opera",
      "palemoon",
      "slimjet",
      "tor",
      "vivaldi",
      "waterfox",
    ] as const,
  },
] as const;

const _flattened = WIPE_MEMORY_RAW_CATEGORIES.flatMap((c) => [...c.processes]);
export const WIPE_MEMORY_RAW_PROCESS_NAMES = [...new Set(_flattened)] as readonly string[];

export type WipeMemoryRawProcessName =
  (typeof WIPE_MEMORY_RAW_CATEGORIES)[number]["processes"][number];

const SET = new Set<string>(WIPE_MEMORY_RAW_PROCESS_NAMES);

/** Map process name → category meta (for labels in UI). */
export function getWipeRawCategoryForProcess(processName: string): (typeof WIPE_MEMORY_RAW_CATEGORIES)[number] | undefined {
  const n = normalizeWipeProcessName(processName);
  for (const cat of WIPE_MEMORY_RAW_CATEGORIES) {
    if ((cat.processes as readonly string[]).includes(n)) return cat;
  }
  return undefined;
}

/** Normalise user/panel input: trim, strip .exe, lowercase. */
export function normalizeWipeProcessName(input: string): string {
  let s = (input ?? "").trim();
  if (s.toLowerCase().endsWith(".exe")) s = s.slice(0, -4);
  return s.toLowerCase();
}

export function isWipeMemoryRawProcessAllowed(name: string): boolean {
  return SET.has(normalizeWipeProcessName(name));
}

function isSafeProcessToken(name: string): boolean {
  return /^[a-zA-Z0-9_.-]{1,80}$/.test(name);
}

/** Shared Zod schema for POST body payload (admin + dashboard routes). */
const rawAddressPayloadSchema = z.object({
  process: z
    .string()
    .min(1)
    .max(80)
    .transform(normalizeWipeProcessName)
    .refine(isSafeProcessToken, { message: "Invalid process name format" })
    .refine(isWipeMemoryRawProcessAllowed, { message: "Process is not allowlisted" }),
  address: z
    .string()
    .regex(/^(0x)?[0-9a-fA-F]{1,16}$/, "Must be a valid hex address"),
  length: z.number().int().min(1).max(4096),
  /** Target a specific PID (svchost / browsers). Omitted = first match by name on client. */
  pid: z.number().int().positive().optional(),
});

const stringScanPayloadSchema = z.object({
  search: z.string().trim().min(2).max(256),
  process: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .transform(normalizeWipeProcessName)
    .refine(isSafeProcessToken, { message: "Invalid process name format" })
    .refine(isWipeMemoryRawProcessAllowed, { message: "Process is not allowlisted" }),
  /** Optional PID for specific-process scans. */
  pid: z.number().int().positive().optional(),
});

export const wipeMemoryRawPayloadSchema = z.union([
  rawAddressPayloadSchema,
  stringScanPayloadSchema,
]);
