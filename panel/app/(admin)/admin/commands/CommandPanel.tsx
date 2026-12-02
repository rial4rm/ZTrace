"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";
import {
  Trash2, Zap, HardDrive, ScrollText, Cpu, Sparkles,
  Loader2, RefreshCw, CheckCircle2, XCircle, Clock, Activity,
  ChevronDown, ChevronUp, User, Wifi, Globe, Shield, Database, Layers,
  Package, Usb, MonitorSmartphone, FileX, FileSearch, Clipboard,
  MemoryStick, Cog, Wrench, AlertTriangle, Crosshair,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { WipeRawProcessSelect } from "@/components/admin/WipeRawProcessSelect";
import {
  WIPE_MEMORY_RAW_CATEGORIES,
  WIPE_MEMORY_RAW_PROCESS_NAMES,
} from "@/lib/wipe-memory-raw";

// â”€â”€â”€ Types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

interface License {
  id:     string;
  key:    string;
  plan:   string;
  status: string;
  user:   { username: string } | null;
}

interface CommandRecord {
  id:          string;
  type:        string;
  status:      string;
  output:      string | null;
  queuedAt:    string;
  completedAt: string | null;
}

type Cmd = {
  type:   string;
  label:  string;
  icon:   React.ComponentType<{ className?: string }>;
  desc:   string;
  danger?: boolean;
};

type WipeCategoryId = (typeof WIPE_MEMORY_RAW_CATEGORIES)[number]["id"];
type RawStringScope = "single" | WipeCategoryId | "all-known";
type RawAddressEntry = {
  id: string;
  address: string;
  length: string;
};

function makeRawAddressEntry(): RawAddressEntry {
  return {
    id: `raw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    address: "",
    length: "64",
  };
}

const TABS: {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  cmds: Cmd[];
}[] = [
  {
    id: "system", label: "System", icon: Layers,
    cmds: [
      { type: "CLEAN_TEMP",              label: "Temp Files",       icon: Trash2,           desc: "C:\\Windows\\Temp"                     },
      { type: "CLEAN_PREFETCH",          label: "Prefetch",         icon: Zap,              desc: "C:\\Windows\\Prefetch"                  },
      { type: "CLEAN_CRASHDUMPS",        label: "Crash Dumps",      icon: FileX,            desc: "%LocalAppData%\\CrashDumps"             },
      { type: "CLEAN_RECENT_DOCS",       label: "Recent Docs",      icon: Clock,            desc: "Shell recent documents list"            },
      { type: "CLEAN_AUTO_DESTINATIONS", label: "Auto Destinations",icon: FileSearch,       desc: "Recent\\AutomaticDestinations"          },
      { type: "CLEAN_JUMPLIST",          label: "Jump List",        icon: Layers,           desc: "Auto + Custom Destinations"             },
      { type: "CLEAN_AMCACHE",           label: "Amcache.hve",      icon: Database,         desc: "C:\\Windows\\AppCompat\\Programs"       },
      { type: "CLEAN_RECENT_FILE_CACHE", label: "RecentFileCache",  icon: FileX,            desc: "AppCompat\\RecentFileCache.bcf"         },
      { type: "CLEAN_THUMBNAIL_CACHE",   label: "Thumbnail Cache",  icon: MonitorSmartphone,desc: "Explorer thumbcache_*.db"               },
      { type: "CLEAN_ICON_CACHE",        label: "Icon Cache",       icon: MonitorSmartphone,desc: "%LocalAppData%\\IconCache.db"           },
      { type: "CLEAN_TIMELINE",          label: "Timeline",         icon: Activity,         desc: "ActivitiesCache.db"                     },
      { type: "CLEAN_WINDOWS_SEARCH",    label: "Windows Search",   icon: FileSearch,       desc: "Search edb.chk"                         },
      { type: "CLEAN_RAC",               label: "RAC Data",         icon: FileX,            desc: "ProgramData\\Microsoft\\RAC"            },
    ],
  },
  {
    id: "registry", label: "Registry", icon: HardDrive,
    cmds: [
      { type: "CLEAN_REGISTRY",          label: "Registry Basics",   icon: HardDrive, desc: "MRU / RecentDocs / MuiCache"          },
      { type: "CLEAN_USER_ASSIST",       label: "User Assist",       icon: Activity,  desc: "UserAssist run-count entries"         },
      { type: "CLEAN_EXTENDED_REGISTRY", label: "Extended Registry", icon: Database,  desc: "BagMRU + FeatureUsage + TypedPaths"   },
      { type: "CLEAN_SHELL_BAGS",        label: "Shell Bags",        icon: Package,   desc: "Shell\\Bags + BagMRU keys"            },
      { type: "CLEAN_ROBLOX_REGISTRY",  label: "Roblox Registry",   icon: Shield,    desc: "Delete known Roblox-cheat registry artifacts", danger: true },
      { type: "CLEAN_MORE_REGISTRY",     label: "Deep Registry",     icon: Layers,    desc: "All registry traces + Uninstall"      },
      { type: "CLEAN_MRU_ALL",           label: "All MRU",           icon: Clock,     desc: "RecentDocs + RunMRU + OpenSave"       },
      { type: "CLEAN_RUNMRU",            label: "Run MRU",           icon: Cog,       desc: "Explorer\\RunMRU"                     },
      { type: "CLEAN_FORM_HISTORY",      label: "Form History",      icon: FileX,     desc: "Typed paths + Open/Save dialogs"      },
      { type: "CLEAN_INSTALLED_PROGRAMS",label: "Installed Programs",icon: Package,   desc: "Uninstall registry keys"              },
      { type: "CLEAN_USB_HISTORY",       label: "USB History",       icon: Usb,       desc: "Enum\\USB + Enum\\USBSTOR"            },
      { type: "CLEAN_USB_KEYS",          label: "USB Full",          icon: Usb,       desc: "USB + MountPoints2 + Portable"        },
      { type: "CLEAN_APP_HISTORY",       label: "App History",       icon: Clock,     desc: "TaskCache + OpenSaveMRU"              },
      { type: "CLEAN_SHIMCACHE",         label: "ShimCache",         icon: Database,  desc: "AppCompatCache + flush"               },
      { type: "CLEAN_APP_COMPAT",        label: "AppCompat Flags",   icon: Shield,    desc: "AppCompatFlags\\Store"                },
      { type: "CLEAN_IE_URLS",           label: "IE TypedURLs",      icon: Globe,     desc: "IE TypedURLs key"                     },
      { type: "CLEAN_SPP",               label: "SPP IDs",           icon: Shield,    desc: "SoftwareProtectionPlatform IDs"       },
      { type: "CLEAN_NVIDIA_REGISTRY",   label: "Nvidia Registry",   icon: Cog,       desc: "NVIDIA Corporation keys"              },
    ],
  },
  {
    id: "logs", label: "Logs", icon: ScrollText,
    cmds: [
      { type: "CLEAN_EVENTLOGS",  label: "Event Logs",    icon: ScrollText, desc: "All Windows event channels"          },
      { type: "DROP_EVENTS",      label: "Drop Events", icon: Zap, desc: "Patch EventLog service in-memory (suppress new writes)", danger: true },
      { type: "CLEAN_WMI_LOGS",   label: "WMI Logs",      icon: FileX,      desc: "System32\\LogFiles\\WMI\\*.log"      },
      { type: "CLEAN_ETL_LOGS",   label: "ETL Logs",      icon: FileX,      desc: "WDI + WMI + WindowsUpdate *.etl"     },
      { type: "CLEAN_AUTOLOGGER", label: "AutoLogger ETL",icon: FileX,      desc: "Diagnosis\\ETLLogs\\AutoLogger"       },
      { type: "CLEAN_NIRSOFT",    label: "NirSoft Logs",  icon: FileSearch, desc: "NirSoft *.cfg / *.txt / *.dat"       },
      { type: "CLEAN_OSFORENSICS",label: "OsForensics",   icon: Shield,     desc: "PassMark OSForensics data"           },
    ],
  },
  {
    id: "browser", label: "Browser", icon: Globe,
    cmds: [
      { type: "CLEAN_BROWSER_CACHE",   label: "Browser Cache",   icon: Globe,  desc: "InetCpl.cpl ClearMyTracksByProcess"                     },
      { type: "CLEAN_BROWSER_HISTORY", label: "Browser History", icon: Clock,  desc: "Chrome / Edge / Firefox Web Data"                       },
      { type: "CLEAN_BROWSER_DATA",    label: "Browser Data",    icon: Trash2, desc: "Kill browsers + delete profile data", danger: true       },
    ],
  },
  {
    id: "network", label: "Network", icon: Wifi,
    cmds: [
      { type: "CLEAN_NETWORK_STATS",   label: "Net Statistics", icon: Wifi,      desc: "netsh interface ip delete statistics" },
      { type: "CLEAN_DNS",             label: "Flush DNS",       icon: Globe,     desc: "ipconfig /flushdns"                   },
      { type: "CLEAN_USN_JOURNAL",     label: "USN Journal",     icon: HardDrive, desc: "fsutil usn deletejournal C: D:"       },
      { type: "CLEAN_MOUNTED_DEVICES", label: "Mounted Devices", icon: HardDrive, desc: "MountedDevices registry entries"      },
      { type: "CLEAN_CLIPBOARD",       label: "Clipboard",       icon: Clipboard, desc: "Empty system clipboard"               },
      { type: "CLEAN_GC",              label: "GC Collect",      icon: Cpu,       desc: "Force .NET garbage collection"        },
    ],
  },
  {
    id: "memory", label: "Memory", icon: Cpu,
    cmds: [
      { type: "CLEAN_MEMORY",           label: "ZeroTrace Mem",  icon: Shield,     desc: "Wipe ZeroTrace / KeyAuth strings"    },
      { type: "CLEAN_MEM_9Z",           label: "9Z",             icon: Cpu,        desc: "Wipe 9Z cheat strings from RAM"      },
      { type: "CLEAN_MEM_SKRIPT",       label: "Skript.gg",      icon: Cpu,        desc: "Wipe Skript.gg strings from RAM"     },
      { type: "CLEAN_MEM_HX",           label: "HX Softwares",   icon: Cpu,        desc: "Wipe hxsoftwares.com from RAM"       },
      { type: "CLEAN_MEM_SUSANO",       label: "Susano.re",      icon: Cpu,        desc: "Wipe susano.re strings from RAM"     },
      { type: "CLEAN_MEM_TZ",           label: "TZ Project",     icon: Cpu,        desc: "Wipe tzproject.com from RAM"         },
      { type: "CLEAN_MEM_MACHO",        label: "Macho Cheats",   icon: Cpu,        desc: "Wipe machocheats.com from RAM"       },
      { type: "CLEAN_MEM_ROBLOX",       label: "Roblox",         icon: Cpu,        desc: "Wipe Roblox strings from RAM"        },
      { type: "CLEAN_MEM_EULEN",        label: "Eulen",          icon: Cpu,        desc: "Wipe Eulen strings from RAM"         },
      { type: "CLEAN_MEM_GOSTH",        label: "Gosth",          icon: Cpu,        desc: "Wipe Gosth strings from RAM"         },
      { type: "CLEAN_MEM_KEYSER",       label: "Keyser",         icon: Cpu,        desc: "Wipe keyser.gg / KeyAuth strings from RAM" },
      { type: "CLEAN_MEM_REDENGINE",    label: "RedEngine",      icon: Cpu,        desc: "Wipe redengine/settings.cock from RAM"},
      { type: "CLEAN_OVERWRITE_MEMORY", label: "Overwrite RAM",  icon: MemoryStick,desc: "Fill 10 MB with random bytes"        },
    ],
  },
  {
    id: "misc", label: "Other", icon: Wrench,
    cmds: [
      { type: "CLEAN_STEAM",    label: "Steam Config",     icon: Package, desc: "Steam\\config folder"              },
      { type: "CLEAN_DEFENDER", label: "Defender History", icon: Shield,  desc: "Windows Defender Scans\\History"   },
      { type: "CLEAN_NVIDIA_TS",label: "Nvidia Timestamps",icon: Cog,     desc: "NVIDIA Drs\\nvAppTimestamps"       },
    ],
  },
];

const ALL_TYPES: Record<string, string> = {
  ...Object.fromEntries(TABS.flatMap((t) => t.cmds.map((c) => [c.type, c.label]))),
  WIPE_MEMORY_RAW: "Memory Wipe",
};

// â”€â”€â”€ Status helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const STATUS_CFG: Record<string, {
  label:   string;
  variant: "default" | "success" | "destructive" | "warning" | "muted";
  icon:    React.ComponentType<{ className?: string }>;
}> = {
  PENDING:   { label: "Pending", variant: "warning",     icon: Clock        },
  EXECUTING: { label: "Running", variant: "default",     icon: Activity     },
  COMPLETED: { label: "Done",    variant: "success",     icon: CheckCircle2 },
  FAILED:    { label: "Failed",  variant: "destructive", icon: XCircle      },
};

function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_CFG[status] ?? { label: status, variant: "muted" as const, icon: Clock };
  const Icon = cfg.icon;
  return (
    <Badge variant={cfg.variant} className="flex items-center gap-1 text-[9px] whitespace-nowrap">
      <Icon className="w-2.5 h-2.5" />{cfg.label}
    </Badge>
  );
}

function timeAgo(iso: string) {
  const d = Date.now() - new Date(iso).getTime();
  if (d < 60_000)     return `${Math.round(d / 1000)}s`;
  if (d < 3_600_000)  return `${Math.round(d / 60_000)}m`;
  return `${Math.round(d / 3_600_000)}h`;
}

// â”€â”€â”€ Main component â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export function CommandPanel({
  licenses,
  initialLicenseId,
  apiBase = "/api/admin/commands",
  showLicenseSelector = true,
}: {
  licenses: License[];
  initialLicenseId: string | null;
  apiBase?: string;
  showLicenseSelector?: boolean;
}) {
  const [licenseId,    setLicenseId]    = useState(initialLicenseId ?? "");
  const [activeTab,    setActiveTab]    = useState("system");
  const [queuing,      setQueuing]      = useState<string | null>(null);
  const [history,      setHistory]      = useState<CommandRecord[]>([]);
  const [refreshing,   setRefreshing]   = useState(false);
  const [lastRefresh,  setLastRefresh]  = useState(new Date());
  const [liveConnected, setLiveConnected] = useState(false);

  const [rawWipeOpen,    setRawWipeOpen]    = useState(false);
  const [recentCommandId, setRecentCommandId] = useState<string | null>(null);
  const [rawProcess,     setRawProcess]     = useState("explorer");
  const [rawPid,         setRawPid]         = useState("");
  const [rawEntries,     setRawEntries]     = useState<RawAddressEntry[]>([makeRawAddressEntry()]);
  const [rawSearch,      setRawSearch]      = useState("");
  const [rawMode,        setRawMode]        = useState<"raw" | "string">("raw");
  const [rawStringScope, setRawStringScope] = useState<RawStringScope>("single");
  const [rawWipeLoading, setRawWipeLoading] = useState(false);

  const selectedLicense = licenses.find((l) => l.id === licenseId) ?? null;
  const currentTab      = TABS.find((t) => t.id === activeTab) ?? TABS[0];
  function markRecentCommand(id: string) {
    setRecentCommandId(id);
    window.setTimeout(() => {
      setRecentCommandId((prev) => (prev === id ? null : prev));
    }, 1400);
  }

  useEffect(() => {
    if (showLicenseSelector) return;
    if (licenseId) return;
    const auto =
      licenses.find((l) => l.status === "ACTIVE")?.id ??
      licenses[0]?.id ??
      "";
    if (auto) setLicenseId(auto);
  }, [showLicenseSelector, licenseId, licenses]);

  const fetchHistory = useCallback(async (quiet = false) => {
    if (!licenseId) { setHistory([]); return; }
    if (!quiet) setRefreshing(true);
    try {
      const res = await fetch(
        `${apiBase}?licenseId=${encodeURIComponent(licenseId)}&limit=30`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const d = await res.json();
        setHistory(d.commands ?? []);
        setLastRefresh(new Date());
      }
    } finally {
      if (!quiet) setRefreshing(false);
    }
  }, [licenseId]);

  useEffect(() => {
    fetchHistory();
    const id = setInterval(() => fetchHistory(true), 15000);
    return () => clearInterval(id);
  }, [fetchHistory]);

  useEffect(() => {
    if (!licenseId) return;

    const sseUrl = `/api/admin/live?licenseId=${encodeURIComponent(licenseId)}`;
    const source = new EventSource(sseUrl);

    source.addEventListener("snapshot", (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data);
        setHistory((payload?.commands ?? []).slice(0, 30));
        setLastRefresh(new Date());
        setLiveConnected(true);
      } catch {
        // keep polling fallback if parse fails
      }
    });

    source.addEventListener("error", () => {
      setLiveConnected(false);
    });

    source.addEventListener("open", () => {
      setLiveConnected(true);
    });

    return () => {
      source.close();
      setLiveConnected(false);
    };
  }, [licenseId]);

  async function queue(type: string) {
    if (!licenseId) return;

    const optimisticId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimistic: CommandRecord = {
      id: optimisticId,
      type,
      status: "PENDING",
      output: "Dispatching...",
      queuedAt: new Date().toISOString(),
      completedAt: null,
    };

    setHistory((prev) => [optimistic, ...prev].slice(0, 30));
    markRecentCommand(optimisticId);
    setQueuing(type);

    try {
      const res = await fetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ licenseId, type }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`${ALL_TYPES[type] ?? type} queued`, { description: "Client executes within 10s" });
        window.setTimeout(() => fetchHistory(true), 1100);
      } else {
        setHistory((prev) => prev.filter((cmd) => cmd.id !== optimisticId));
        toast.error(data.error ?? "Failed to queue command");
      }
    } catch {
      setHistory((prev) => prev.filter((cmd) => cmd.id !== optimisticId));
      toast.error("Network error");
    } finally {
      setQueuing(null);
    }
  }

  async function queueRawWipe() {
    if (!licenseId) return;
    const targetProcess = rawProcess.trim();
    const pidStr = rawPid.trim();
    let pid: number | undefined;

    if (pidStr.length > 0) {
      const n = parseInt(pidStr, 10);
      if (Number.isNaN(n) || n <= 0) {
        toast.error("PID must be a positive integer (or leave empty for first match by name)");
        return;
      }
      pid = n;
    }

    setRawWipeLoading(true);
    try {
      const queuePayload = async (payload: Record<string, unknown>) => {
        const res = await fetch(apiBase, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            licenseId,
            type: "WIPE_MEMORY_RAW",
            payload,
          }),
        });
        const body = await res.json().catch(() => ({}));
        return { ok: res.ok, error: body?.error as string | undefined };
      };

      if (rawMode === "string") {
        const search = rawSearch.trim();
        if (search.length < 2) {
          toast.error("Search string must be at least 2 characters");
          setRawWipeLoading(false);
          return;
        }
        if (rawStringScope === "single" && !targetProcess) {
          toast.error("Select a target process");
          setRawWipeLoading(false);
          return;
        }
        if (pid != null && rawStringScope !== "single") {
          toast.error("PID is only available when scanning one selected process");
          setRawWipeLoading(false);
          return;
        }

        const scopeProcesses =
          rawStringScope === "single"
            ? [targetProcess]
            : rawStringScope === "all-known"
              ? [...WIPE_MEMORY_RAW_PROCESS_NAMES]
              : [...(WIPE_MEMORY_RAW_CATEGORIES.find((c) => c.id === rawStringScope)?.processes ?? [])];

        if (scopeProcesses.length === 0) {
          toast.error("No known processes found for this scan scope");
          setRawWipeLoading(false);
          return;
        }

        let queued = 0;
        const failed: string[] = [];
        for (const process of scopeProcesses) {
          const { ok } = await queuePayload({
            search,
            process,
            ...(pid != null ? { pid } : {}),
          });
          if (ok) queued++;
          else failed.push(process);
        }

        if (queued > 0) {
          const scopeLabel =
            rawStringScope === "single"
              ? targetProcess
              : rawStringScope === "all-known"
                ? "all known processes"
                : (WIPE_MEMORY_RAW_CATEGORIES.find((c) => c.id === rawStringScope)?.title ?? "process group");
          toast.success(`String wipe queued (${queued}/${scopeProcesses.length})`, {
            description: `"${search}" in ${scopeLabel}`,
          });
          setRawSearch("");
          setRawPid("");
          setRawEntries([makeRawAddressEntry()]);
          fetchHistory();
        } else {
          toast.error("Failed to queue string wipe");
        }

        if (failed.length > 0) {
          const preview = failed.slice(0, 4).join(", ");
          const extra = failed.length > 4 ? ` +${failed.length - 4} more` : "";
          toast.error(`Failed for ${failed.length} process(es)`, {
            description: preview + extra,
          });
        }
      } else {
        if (!targetProcess) {
          toast.error("Select a target process");
          setRawWipeLoading(false);
          return;
        }

        const activeRows = rawEntries.filter((r) => r.address.trim().length > 0 || r.length.trim().length > 0);
        if (activeRows.length === 0) {
          toast.error("Add at least one raw address row");
          setRawWipeLoading(false);
          return;
        }

        let queued = 0;
        let failed = 0;
        for (let i = 0; i < activeRows.length; i++) {
          const row = activeRows[i];
          const addr = row.address.trim();
          const len = parseInt(row.length, 10);

          if (!addr || !/^(0x)?[0-9a-fA-F]{1,16}$/i.test(addr)) {
            toast.error(`Row ${i + 1}: invalid address (use hex, e.g. 0x7FF400001234)`);
            setRawWipeLoading(false);
            return;
          }
          if (Number.isNaN(len) || len < 1 || len > 4096) {
            toast.error(`Row ${i + 1}: length must be 1 - 4096 bytes`);
            setRawWipeLoading(false);
            return;
          }

          const rawPayload: Record<string, unknown> = {
            process: targetProcess.trim(),
            address: addr,
            length: len,
            ...(pid != null ? { pid } : {}),
          };
          const { ok } = await queuePayload(rawPayload);
          if (ok) queued++;
          else failed++;
        }

        if (queued > 0) {
          const pidHint = pid != null ? ` pid=${pid}` : "";
          toast.success(`Raw wipe queued (${queued}/${activeRows.length})`, {
            description: `${targetProcess}${pidHint}`,
          });
          setRawSearch("");
          setRawPid("");
          setRawEntries([makeRawAddressEntry()]);
          fetchHistory();
        } else {
          toast.error("Failed to queue raw wipes");
        }
        if (failed > 0) {
          toast.error(`${failed} raw wipe row(s) failed to queue`);
        }
      }
    } catch { toast.error("Network error"); }
    finally  { setRawWipeLoading(false); }
  }

  return (
    <div className="space-y-4">

      {/* â”€â”€ License selector (admin) / auto-target info (user) â”€â”€ */}
      <div className="surface-panel p-5">
        {showLicenseSelector ? (
          <>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Target Client</p>
            <p className="text-[11px] text-gray-600 mb-3">Select which license / machine to command</p>
            <LicenseSelectorDropdown
              value={licenseId}
              onChange={setLicenseId}
              licenses={licenses}
            />
          </>
        ) : (
          <>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Bound License</p>
            <p className="text-[11px] text-gray-600 mb-3">Commands are automatically targeted to your own license</p>
            <div className="rounded-lg border border-white/[0.08] bg-black/50 px-3 py-2 text-sm text-gray-200">
              {selectedLicense
                ? `${selectedLicense.key} [${selectedLicense.plan}]`
                : "No license found"}
            </div>
          </>
        )}

        {selectedLicense && (
          <div className="flex items-center gap-3 mt-3 pt-3 border-t border-white/[0.05]">
            <div className="flex items-center gap-1.5 text-xs text-gray-500">
              <User className="w-3 h-3" />
              {selectedLicense.user
                ? <span className="text-gray-200 font-medium">{selectedLicense.user.username}</span>
                : <span className="italic opacity-50">Unassigned</span>}
            </div>
            <div className="w-px h-3 bg-white/10" />
            <Badge
              variant={selectedLicense.plan === "LIFETIME_PLUS" ? "success" : "default"}
              className="text-[9px]"
            >
              {selectedLicense.plan === "LIFETIME_PLUS" ? "Lifetime Plus" : selectedLicense.plan}
            </Badge>
            <Badge
              variant={selectedLicense.status === "ACTIVE" ? "success" : "destructive"}
              className="text-[9px]"
            >
              {selectedLicense.status}
            </Badge>
          </div>
        )}
      </div>

      {/* â”€â”€ Full Clean â”€â”€ */}
      <button
        disabled={!licenseId || !!queuing}
        onClick={() => queue("CLEAN_ALL")}
        className={cn(
          "w-full flex items-center justify-between px-5 py-4 rounded-xl transition-all duration-200",
          "glass-red hover:bg-red-500/10 hover:border-red-500/30",
          "disabled:opacity-40 disabled:cursor-not-allowed text-left",
          !licenseId || !!queuing ? "" : "hover:shadow-[0_0_30px_rgba(239,68,68,0.12)]",
        )}
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-red-500/10">
            {queuing === "CLEAN_ALL"
              ? <Loader2 className="w-4 h-4 animate-spin text-red-400" />
              : <Sparkles className="w-4 h-4 text-red-400" />}
          </div>
          <div>
            <p className="text-sm font-bold text-red-400">Full Clean - Run Everything</p>
            <p className="text-[10px] text-gray-600">Runs every operation in sequence</p>
          </div>
        </div>
        <AlertTriangle className="w-4 h-4 text-red-400/50" />
      </button>

      {/* â”€â”€ Command tabs â”€â”€ */}
      <div className={cn("surface-table overflow-hidden", !licenseId && "opacity-50")}>
        {/* Tab bar */}
        <div className="flex items-center gap-0.5 px-3 pt-3 pb-0 overflow-x-auto border-b border-white/[0.05]">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-2 rounded-t-lg text-xs whitespace-nowrap transition-all duration-150 -mb-px border-b-2",
                  activeTab === tab.id
                    ? "bg-primary/10 text-primary border-primary/40"
                    : "text-gray-600 hover:text-gray-300 hover:bg-white/[0.03] border-transparent"
                )}
              >
                <Icon className="w-3 h-3" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Command grid â€” fixed height, scrollable */}
        <div className="p-4">
          <div className="h-[348px] overflow-y-auto space-y-3 pr-0.5">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {currentTab.cmds.map(({ type, label, icon: Icon, desc, danger }) => {
                const isQ = queuing === type;
                return (
                  <button
                    key={type}
                    disabled={!licenseId || !!queuing}
                    onClick={() => queue(type)}
                    className={cn(
                      "flex flex-col items-start gap-2 p-3 rounded-lg border text-left transition-all duration-150",
                      "disabled:cursor-not-allowed disabled:opacity-50",
                      danger
                        ? "border-red-500/20 bg-red-500/[0.03] hover:bg-red-500/[0.08] hover:border-red-500/30"
                        : "border-white/[0.06] bg-white/[0.01] hover:bg-white/[0.04] hover:border-primary/20",
                      !licenseId && "pointer-events-none",
                    )}
                  >
                    <div className={cn(
                      "flex items-center justify-center w-6 h-6 rounded-md",
                      danger ? "bg-red-500/10" : "bg-primary/10",
                    )}>
                      {isQ
                        ? <Loader2 className="w-3 h-3 animate-spin text-primary" />
                        : <Icon className={cn("w-3 h-3", danger ? "text-red-400" : "text-primary")} />}
                    </div>
                    <div>
                      <p className={cn("text-[11px] font-semibold leading-tight", danger ? "text-red-400" : "text-gray-200")}>
                        {label}
                      </p>
                      <p className="text-[9px] text-gray-600 leading-tight mt-0.5 line-clamp-1">
                        {desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

          {/* Raw Memory Wipe â€” Memory tab only */}
          {activeTab === "memory" && (
            <div className="rounded-lg border border-orange-500/20 bg-orange-500/[0.03]">
              <button
                className="w-full flex items-center justify-between px-4 py-3 text-left"
                onClick={() => setRawWipeOpen((v) => !v)}
              >
                <div className="flex items-center gap-2">
                  <div className="flex items-center justify-center w-6 h-6 rounded-md bg-orange-500/10">
                    <Crosshair className="w-3 h-3 text-orange-400" />
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-orange-400">Memory Wipe (Raw / String)</p>
                    <p className="text-[9px] text-gray-600">
                      Queue raw address wipes or string-based memory scans for known process targets
                    </p>
                  </div>
                </div>
                {rawWipeOpen
                  ? <ChevronUp   className="w-3.5 h-3.5 text-gray-600" />
                  : <ChevronDown className="w-3.5 h-3.5 text-gray-600" />}
              </button>

              {rawWipeOpen && (
                <div className="px-4 pb-4 space-y-3 border-t border-orange-500/15 pt-3">
                  <div className="rounded-lg border border-white/[0.06] bg-black/35 px-3 py-2.5 space-y-1.5">
                    <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                      What this does
                    </p>
                    <p className="text-[10px] text-gray-500 leading-relaxed">
                      <span className="text-gray-400">Raw mode</span> zeros bytes at one exact address
                      (you provide address + length). <span className="text-gray-400">String mode</span>{" "}
                      scans process memory for a string and null-wipes matches using the same cleaner engine.
                      Both modes target a selected allowlisted process.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
                      Mode
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setRawMode("raw")}
                        className={cn(
                          "h-8 px-3 rounded-md text-[10px] font-semibold border transition-colors",
                          rawMode === "raw"
                            ? "border-orange-400/50 bg-orange-500/15 text-orange-300"
                            : "border-white/[0.08] bg-black/40 text-gray-400 hover:text-gray-200"
                        )}
                      >
                        Raw Address
                      </button>
                      <button
                        type="button"
                        onClick={() => setRawMode("string")}
                        className={cn(
                          "h-8 px-3 rounded-md text-[10px] font-semibold border transition-colors",
                          rawMode === "string"
                            ? "border-orange-400/50 bg-orange-500/15 text-orange-300"
                            : "border-white/[0.08] bg-black/40 text-gray-400 hover:text-gray-200"
                        )}
                      >
                        String Scan
                      </button>
                    </div>
                  </div>

                  {rawMode === "string" && (
                    <div className="space-y-3">
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
                          Search String
                        </label>
                        <Input
                          value={rawSearch}
                          onChange={(e) => setRawSearch(e.target.value)}
                          placeholder='e.g. keyauth.win'
                          disabled={!licenseId}
                          className="h-8 text-xs font-mono bg-black/50 border-white/[0.08]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
                          String Scan Scope
                        </label>
                        <select
                          value={rawStringScope}
                          onChange={(e) => setRawStringScope(e.target.value as RawStringScope)}
                          disabled={!licenseId}
                          className="h-8 w-full rounded-md border border-white/[0.08] bg-black/50 px-2 text-[11px] text-gray-200"
                        >
                          <option value="single">Selected process only</option>
                          {WIPE_MEMORY_RAW_CATEGORIES.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.title} ({cat.processes.length})
                            </option>
                          ))}
                          <option value="all-known">All known processes ({WIPE_MEMORY_RAW_PROCESS_NAMES.length})</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
                      Target process
                    </label>
                    <WipeRawProcessSelect
                      value={rawProcess}
                      onChange={setRawProcess}
                      disabled={!licenseId || (rawMode === "string" && rawStringScope !== "single")}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
                      PID (optional)
                    </label>
                    <Input
                      type="number"
                      min={1}
                      value={rawPid}
                      onChange={(e) => setRawPid(e.target.value)}
                      placeholder="e.g. 12345"
                      disabled={!licenseId || (rawMode === "string" && rawStringScope !== "single")}
                      className="h-8 text-xs font-mono bg-black/50 border-white/[0.08]"
                    />
                    <p className="text-[9px] text-gray-600">
                      Leave empty to use the <span className="text-gray-500">first</span> running instance
                      of that name. Set PID when several <span className="font-mono text-gray-500">svchost</span>{" "}
                      or browser processes exist and your address belongs to a specific one.
                    </p>
                  </div>

                  {rawMode === "raw" && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
                          Raw Address Table
                        </label>
                        <button
                          type="button"
                          onClick={() => setRawEntries((prev) => [...prev, makeRawAddressEntry()])}
                          disabled={!licenseId}
                          className="h-7 px-2.5 rounded-md border border-white/[0.08] bg-black/40 text-[10px] text-gray-300 hover:bg-black/60 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          + Add row
                        </button>
                      </div>

                      <div className="rounded-lg border border-white/[0.08] overflow-hidden">
                        <div className="grid grid-cols-[1fr_90px_40px] gap-2 px-2.5 py-1.5 bg-black/35 text-[9px] text-gray-500 uppercase tracking-wider">
                          <span>Hex Address</span>
                          <span>Bytes</span>
                          <span></span>
                        </div>
                        <div className="space-y-1.5 p-2">
                          {rawEntries.map((row, idx) => (
                            <div key={row.id} className="grid grid-cols-[1fr_90px_40px] gap-2">
                              <Input
                                value={row.address}
                                onChange={(e) => setRawEntries((prev) => prev.map((x) => x.id === row.id ? { ...x, address: e.target.value } : x))}
                                placeholder={`0x7FF4000012${(idx + 10).toString(16).toUpperCase()}`}
                                disabled={!licenseId}
                                className="h-8 text-xs font-mono bg-black/50 border-white/[0.08]"
                              />
                              <Input
                                type="number"
                                value={row.length}
                                onChange={(e) => setRawEntries((prev) => prev.map((x) => x.id === row.id ? { ...x, length: e.target.value } : x))}
                                min={1}
                                max={4096}
                                disabled={!licenseId}
                                className="h-8 text-xs bg-black/50 border-white/[0.08]"
                              />
                              <button
                                type="button"
                                onClick={() => setRawEntries((prev) => prev.length <= 1 ? prev : prev.filter((x) => x.id !== row.id))}
                                disabled={!licenseId || rawEntries.length <= 1}
                                className="h-8 rounded-md border border-white/[0.08] bg-black/40 text-gray-400 hover:text-red-300 hover:border-red-500/30 disabled:opacity-40 disabled:cursor-not-allowed"
                                title="Remove row"
                              >
                                <Trash2 className="w-3.5 h-3.5 mx-auto" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  <button
                    disabled={
                      !licenseId ||
                      rawWipeLoading ||
                      (rawMode === "raw"
                        ? !rawEntries.some((r) => r.address.trim().length > 0)
                        : !rawSearch.trim())
                    }
                    onClick={queueRawWipe}
                    className="w-full h-8 flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold bg-orange-500/80 hover:bg-orange-500 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {rawWipeLoading
                      ? <><Loader2 className="w-3 h-3 animate-spin" />Queuing...</>
                      : <><Crosshair className="w-3 h-3" />{rawMode === "raw" ? "Queue Raw Wipe" : "Queue String Wipe"}</>}
                  </button>
                </div>
              )}
            </div>
          )}
          </div>{/* end h-[348px] scrollable */}
        </div>{/* end p-4 */}
      </div>{/* end glass tab panel */}

      {/* â”€â”€ Command history â”€â”€ */}
      <div className="surface-table overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.05]">
          <div>
            <p className="text-sm font-semibold text-white">Command History</p>
            <p className="text-[11px] text-gray-600">
              {liveConnected ? "Live stream connected" : "Auto-refresh fallback"} | last {timeAgo(lastRefresh.toISOString())} ago
            </p>
          </div>
          <button
            onClick={() => fetchHistory()}
            disabled={refreshing || !licenseId}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-gray-500 hover:text-gray-200 hover:bg-white/[0.05] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <RefreshCw className={cn("w-3 h-3", refreshing && "animate-spin-slow")} />
            Refresh
          </button>
        </div>

        {!licenseId ? (
          <p className="px-5 py-6 text-xs text-gray-600">Select a license above.</p>
        ) : history.length === 0 ? (
          <p className="px-5 py-6 text-xs text-gray-600">No commands yet - queue one above.</p>
        ) : (
          <div className="h-[520px] overflow-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-white/[0.04]">
                  {["Time", "Operation", "Status", "Output"].map((h) => (
                    <th key={h} className="text-left px-4 py-2.5 text-[10px] font-semibold text-gray-600 uppercase tracking-wider">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.map((cmd) => (
                  <tr key={cmd.id} className={cn("border-b border-white/[0.03] last:border-0 hover:bg-white/[0.02] transition-colors", recentCommandId === cmd.id && "bg-primary/10 animate-fade-in-up")}>
                    <td className="px-4 py-2.5 text-gray-600 tabular-nums whitespace-nowrap">
                      {timeAgo(cmd.queuedAt)}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-gray-200 whitespace-nowrap">
                      {ALL_TYPES[cmd.type] ?? cmd.type}
                    </td>
                    <td className="px-4 py-2.5 space-y-1"><StatusBadge status={cmd.status} /><StatusTimeline status={cmd.status} /></td>
                    <td className="px-4 py-2.5 text-gray-500 max-w-xs">
                      {cmd.output
                        ? <span className="truncate block font-mono text-[10px]" title={cmd.output}>{cmd.output}</span>
                        : <span className="opacity-30">-</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function StatusTimeline({ status }: { status: string }) {
  const level = status === "FAILED" ? 2 : status === "COMPLETED" ? 3 : status === "EXECUTING" ? 2 : 1;
  return (
    <div className="flex items-center gap-1.5">
      {[1, 2, 3].map((step) => (
        <span
          key={step}
          className={cn(
            "h-1 w-5 rounded-full transition-colors",
            step <= level ? "bg-primary/70" : "bg-white/10",
            status === "FAILED" && step === 3 && "bg-red-500/70"
          )}
        />
      ))}
    </div>
  );
}
function formatLicenseLabel(license: License) {
  return `${license.key}${license.user ? ` | @${license.user.username}` : " | unassigned"} [${license.plan}]${
    license.status !== "ACTIVE" ? ` | ${license.status}` : ""
  }`;
}

function LicenseSelectorDropdown({
  value,
  onChange,
  licenses,
}: {
  value: string;
  onChange: (next: string) => void;
  licenses: License[];
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = licenses.find((l) => l.id === value) ?? null;

  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onEsc);
    };
  }, []);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "w-full rounded-lg border px-3 py-2 text-left text-sm transition-colors",
          "flex items-center justify-between gap-2",
          open
            ? "border-primary/35 bg-black/70"
            : "border-white/[0.08] bg-black/50 hover:border-white/[0.14] hover:bg-black/60"
        )}
      >
        <span className={cn("truncate", selected ? "text-gray-200" : "text-gray-500")}>
          {selected ? formatLicenseLabel(selected) : "- Pick a license -"}
        </span>
        <ChevronDown className={cn("w-4 h-4 text-gray-600 shrink-0 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-lg border border-white/[0.1] bg-[#090d14]/95 backdrop-blur-md shadow-[0_16px_40px_rgba(0,0,0,0.5)] max-h-64 overflow-y-auto">
          {licenses.map((l) => {
            const isSelected = l.id === value;
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => {
                  onChange(l.id);
                  setOpen(false);
                }}
                className={cn(
                  "w-full px-3 py-2.5 text-left text-sm border-b border-white/[0.04] last:border-0",
                  "transition-colors",
                  isSelected
                    ? "bg-primary/[0.14] text-white"
                    : "text-gray-300 hover:bg-white/[0.05]"
                )}
              >
                <div className="truncate">{formatLicenseLabel(l)}</div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
