# ZeroTrace Windows Client (Educational)

A **.NET Framework 4.8** console agent in the [ZeroTrace monorepo](../README.md). Authenticates to the panel in [`../panel`](../panel). Research context: [`../docs/RESEARCH.md`](../docs/RESEARCH.md).

## Disclaimer

- **Administrator** rights are required for most operations.
- Operations can delete logs, registry keys, prefetch, USN journal data, and modify process memory—irreversible on a live system.
- Use only on **your own machines** or with **explicit authorization**. Authors are not liable for misuse.

## What this project is

The **client (agent)** half of ZeroTrace:

1. Authenticate with `--license <KEY>` or `--download --token <TOKEN>` (via panel-issued token).
2. Receive a JWT and an **allowed_commands** profile from the panel.
3. Run an **adaptive command poller** (fast drain when busy, backoff when idle).
4. Execute each remote command through `Cleaner` / `MemoryCleaner` / `Scanner`.
5. On exit: optional memory string scrub, temp cleanup, and scheduled self-deletion of the binary.

Anti-analysis: `SecurityGuard` watches for forbidden processes; violations can report to the panel and exit.

## Repository layout

```
Cleaner Project/
  Program.cs           Entry: elevation, auth, watchdogs, exit routine
  ZeroTraceApi.cs      HWID, HTTP client, auth/poll/result/ping
  CommandPoller.cs     Poll loop + command dispatch (maps API types → methods)
  Cleaner.cs           File, registry, event log, network artifact routines
  MemoryCleaner.cs     Process memory search/scrub helpers
  Scanner.cs           FiveM/Roblox/unified scan reporting
  SecurityGuard.cs     Forbidden process detection
  Logger.cs            Colored console logging
  app.manifest         UAC / execution level
Cleaner Project.sln    Visual Studio solution
```

Build tooling: **Costura.Fody** embeds dependencies into a single executable; assembly title/product are randomized per build (`GeneratedAssemblyBrand.cs`).

## How it works

```
┌─────────────┐     license/HWID or token      ┌──────────────┐
│  Program    │ ─────────────────────────────► │ Panel API    │
│  (admin)    │ ◄──────── JWT + profile ───────│ /api/client  │
└──────┬──────┘                                └──────────────┘
       │
       ├── SecurityWatchdog (forbidden processes)
       ├── PresencePingLoop (online detection)
       ├── Initial MemoryCleaner.zerotrace (optional lsass)
       └── CommandPoller.Run() ──► poll pending ──► execute ──► POST result
```

**HWID** (`ZeroTraceApi` / `HwidHelper`):

`SHA-256(disk_serial + motherboard_uuid + primary_mac)` — only the hash is sent to the server.

**Panel URL:** `ZeroTraceApi.cs` defines `PanelUrl` (default points at the author's old deployment). **Change this** to your panel's `NEXT_PUBLIC_APP_URL` before building for your environment.

## Command surface (educational overview)

`CommandPoller` maps panel `CommandType` strings to static methods. Categories include:

| Category | Examples |
|----------|----------|
| Files & caches | `CLEAN_TEMP`, `CLEAN_PREFETCH`, `CLEAN_BROWSER_*`, `CLEAN_STEAM`, … |
| Registry / MRU | `CLEAN_REGISTRY`, `CLEAN_SHELL_BAGS`, `CLEAN_USB_HISTORY`, … |
| Event logs / ETW | `CLEAN_EVENTLOGS`, `DROP_EVENTS` |
| System / network | `CLEAN_USN_JOURNAL`, `CLEAN_DNS`, `CLEAN_NETWORK_STATS`, … |
| Memory | `CLEAN_MEMORY`, `CLEAN_MEM_*`, `WIPE_MEMORY_RAW`, `CLEAN_OVERWRITE_MEMORY` |
| Scans | `SCAN_FIVEM_QUICK/DEEP`, `SCAN_ROBLOX_*`, `SCAN_UNIFIED`, `SCAN_PROC` |
| Composite | `CLEAN_ALL` |

Studying this list helps understand **where Windows leaves artifacts** (prefetch, ShimCache, Amcache, SRU, etc.)—the same knowledge forensics courses teach, inverted here as removal routines.

## Prerequisites

- Windows 10/11 x64
- **Visual Studio 2019+** with .NET desktop development workload
- **.NET Framework 4.8** targeting pack
- NuGet restore (Costura.Fody, System.Net.Http, etc.)
- A running **ZeroTrace Panel** with a valid license or download token

## Build

1. Open `Cleaner Project.sln` in Visual Studio.
2. Set configuration to **Release | Any CPU**.
3. Restore NuGet packages (right-click solution → Restore).
4. Update `PanelUrl` in `ZeroTraceApi.cs` to your panel base URL.
5. Build — output under `Cleaner Project\bin\Release\`.

Upload the built `.exe` in the panel **Admin → Versions** and set it as current.

## Run (CLI)

The process **exits immediately** if neither `--license` nor `--token` is provided (no window, no console).

```text
Cleaner.exe --license XXXX-XXXX-XXXX-XXXX
Cleaner.exe --token <download-or-api-token>
```

Optional:

```text
--no-lsass-initial-wipe   Skip lsass in the first memory scrub pass
```

If not elevated, the app re-launches itself with `runas` (UAC prompt).

**Deploy pattern from the panel:** PowerShell downloads via `Invoke-WebRequest` and starts the exe with `--token …` (see panel dashboard).

## Exit behavior

On Ctrl+C, close, or shutdown, `RunExitRoutine` may:

- Final memory scrub (including browser processes if enabled)
- Clear temp files
- Schedule a delayed batch file to delete the executable (and related artifacts per project logic)

Review `Program.cs` before running on any machine you care about.

## Pairing with the panel

| Step | Panel | Client |
|------|-------|--------|
| 1 | Create license + user redeem | — |
| 2 | User generates token / one-liner | Download & run with `--token` |
| 3 | Queue commands in UI | Poller executes & reports |
| 4 | View logs / scans | `Scanner` POSTs findings |

## Learning goals

- **Agent polling** vs push (WebSockets): backoff, idempotency, result callbacks.
- **Licensing**: HWID binding, JWT scope, plan-based command allowlists.
- **Windows API usage**: SCM, registry, event logs, `ReadProcessMemory` / `WriteProcessMemory` (privileged).
- **Operational security**: rate limits, token hashing, treating agent output as untrusted.

## License

Educational / reference release. Add your own license file if you redistribute. No warranty.