# ZTrace — Research Archive (Monorepo)

**Repository:** [github.com/rial4rm/ZTrace](https://github.com/rial4rm/ZTrace)

A consolidated **research and education** archive (**ZTrace**): a **Next.js control panel** and a **Windows .NET agent** that demonstrate remote licensing, command queues, artifact-oriented system interaction, and scanner/reporting pipelines.

This is **not** a supported product. It is archived source for studying architecture, security tradeoffs, and Windows data retention—not for cheating, evading anti-cheat, or use on systems without permission.

## Repository map

| Path | What it is |
|------|------------|
| [`panel/`](./panel/) | Web UI + APIs (Discord login, licenses, commands, downloads, scans) |
| [`client/`](./client/) | Elevated Windows agent (auth, poll, execute, scan, report) |
| [`docs/HIGHLIGHTS.md`](./docs/HIGHLIGHTS.md) | **Technical highlights** — EventLog drop patch, scanners, memory, artifacts |
| [`docs/RESEARCH.md`](./docs/RESEARCH.md) | Research notes: logic, flows, threat model |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | End-to-end diagrams and module index |

Legacy zip extracts `Panel-main/` and `Cleaner-Project-main/` are ignored by git; use **`panel/`** and **`client/`** only.

## What is in this project (high level)

**Panel** — TypeScript / Next.js 16, MySQL via Prisma:

- OAuth sessions (Discord) for humans; JWT bearer tokens for the agent
- License keys, plans, HWID lock, expiry, revoke
- Command queue with transactional claim (`PENDING` → `EXECUTING`)
- Versioned client binary hosting + token-gated download
- Scan results stored as `Scan` + `Finding` rows for the dashboard
- Rate limits, structured audit logs, admin vs user routes (`proxy.ts`)

**Client** — C# .NET Framework 4.8:

- Requires `--license` or `--token`; UAC elevation
- Computes **HWID hash** locally; talks HTTPS to panel
- **Adaptive polling** for remote commands (maps 80+ command types to `Cleaner` / `MemoryCleaner` / `Scanner`)
- **SecurityGuard** — exits if analysis tooling processes are detected (research: anti-tamper pattern)
- **Exit routine** — optional memory scrub, temp cleanup, self-delete batch

Together they form a classic **SaaS-style remote agent** pattern (similar in shape to MDM or RMM, but aimed at trace manipulation research).

## Notable mechanisms (read first)

See **[`docs/HIGHLIGHTS.md`](./docs/HIGHLIGHTS.md)** for depth; summary:

| Topic | Command / area | Why it matters |
|--------|----------------|----------------|
| **EventLog “drop” (Mimikatz-style)** | `DROP_EVENTS` → `NativePatchEventLogDrop()` | Patches **`wevtsvc.dll` inside the EventLog service process** so new events are not written; build-specific byte patterns + live verify/brute-force fallback—not just `.evtx` deletion |
| **Event log clearing** | `CLEAN_EVENTLOGS` | Parallel `ClearLog` on all channels; scanners flag **1102/104** and low channel counts |
| **Forensics mirror scans** | `SCAN_UNIFIED`, `SCAN_FIVEM_*`, `SCAN_ROBLOX_*` | Same indicator families many `CLEAN_MEM_*` / file commands target—study detection vs removal |
| **Cross-process memory** | `MemoryCleaner`, `WIPE_MEMORY_RAW` | String scrub and admin-specified process memory writes |
| **Execution traces** | Prefetch, Amcache, ShimCache, USN, SRU, USB MRU, … | Mapped in `Cleaner.cs` + `CommandPoller` |
| **Anti-analysis** | `SecurityGuard` | Debugger/sniffer process names → license revoke API |

## How to use this repo (safely)

1. Read [`docs/RESEARCH.md`](./docs/RESEARCH.md) before running anything on a real machine.
2. Deploy **panel** on an isolated lab host (`panel/env.example` → `.env.local`, MySQL, Discord app).
3. Build **client** in Visual Studio; set `PanelUrl` in `client/Cleaner Project/ZeroTraceApi.cs` to your panel URL.
4. Use **VM snapshots** — many commands delete logs, registry keys, and prefetch; some touch process memory.

Do **not** run the client on production PCs or any environment you do not own.

## Quick start

### Panel

```bash
cd panel
cp env.example .env.local   # Windows: copy env.example .env.local
npm install
npm run db:generate && npm run db:push
npm run dev
```

Promote your user to `ADMIN` in the database after first Discord login. Upload a built client under **Admin → Versions**.

### Client

1. Open `client/Cleaner Project.sln` in Visual Studio (Release, Any CPU).
2. Restore NuGet packages; edit `PanelUrl` in `ZeroTraceApi.cs`.
3. Run: `YourBuild.exe --license XXXX-XXXX-XXXX-XXXX`

See [`panel/README.md`](./panel/README.md) and [`client/README.md`](./client/README.md) for detail.

## Research focus (why this repo exists)

Students and defenders can use this archive to study:

- **Symmetric forensics** — each `CLEAN_*` command targets a well-known Windows artifact class (prefetch, Amcache, ShimCache, USN journal, SRU, etc.); scanners look for the inverse (residual strings, paths, registry values).
- **Control plane design** — HWID binding, hashed tokens, plan-based allowlists, command lifecycle.
- **Client hardening patterns** — forbidden-process watchdog, license revoke on violation API.
- **Operational security** — rate limits, no raw HWID storage, treating agent output as untrusted.

Full write-up: [`docs/RESEARCH.md`](./docs/RESEARCH.md).

## Disclaimer

Authors provide **no warranty**. Misuse (ToS violations, unauthorized access, evidence destruction on third-party systems) is your responsibility. GitHub visibility does not imply endorsement of any use case.

## License

Research / reference distribution. Add your own `LICENSE` file if you fork.