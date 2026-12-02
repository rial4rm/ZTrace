# ZTrace — what this archive is for

**Educational purposes only.** Use on systems you own, in a lab or VM—not to cheat or bypass game rules.

---

## Purpose

ZTrace bundles a **web panel** and a **Windows client** so you can **study** how third-party tools attempt to remove traces that Windows (and games) normally keep for security, forensics, and anti-cheat.

The code is written in the context of **Roblox** and **FiveM** cheat ecosystems: loaders, licensing sites, memory strings, and “PC check” style hunting. The same ideas apply more broadly to Windows anti-forensics research.

---

## What you can study here

### 1. Clearing things Windows does not want cleared

The client implements many operations that need **Administrator** and touch protected or sensitive data:

- **Event logs** — mass clear (`CLEAN_EVENTLOGS`) and an advanced **EventLog service patch** (`DROP_EVENTS`) modeled on Mimikatz `event::drop`, which tries to stop *new* events from being written inside `wevtsvc.dll`, not only delete `.evtx` files.
- **Execution history** — Prefetch, Amcache, ShimCache, UserAssist, shell bags, USB history, and similar.
- **NTFS / system telemetry** — USN journal, SRU network stats, Defender-related logs, WMI/ETL logs, and more.
- **Process memory** — scrubbing strings from system processes (and optional cross-process wipe commands).

These are the kinds of changes that break normal “user cleanup” expectations and are relevant to **incident response** and **defender** coursework: *what* gets targeted, *what evidence can remain*, and *what fails without kernel/EDR visibility*.

### 2. Roblox & FiveM cheat–oriented logic

Commands and scans are named and wired for that world:

- **Clean side:** game-related registry, memory string lists (`CLEAN_MEM_*`), Steam, browsers, composite `CLEAN_ALL`.
- **Game context:** artifact removal aligned with how loaders and injectors leave files, registry, and RAM behind on FiveM / GTA / CitizenFX and RobloxPlayerBeta.

The panel exposes these as typed remote commands; the client runs them when polled.

### 3. Scanner (the other half of the research)

The **scanner** is the mirror image of the cleaner:

- **`SCAN_FIVEM_*`**, **`SCAN_ROBLOX_*`**, **`SCAN_UNIFIED`**, **`SCAN_PROC`** — search paths, registry, events, and memory for indicators (cheat brands, domains, loader names, suspicious log clears like **1102/104**, etc.).
- Results upload to the panel as **findings** with severity scores—similar in spirit to community “PC checks,” useful for learning **what defenders look for**.

Studying **scanner hits** next to **`CLEAN_*` / `CLEAN_MEM_*`** shows the cat-and-mouse: one list finds what the other tries to erase.

### 4. Control plane (how it is wired)

Discord login, licenses, HWID hash, command queue, and client download—not the core Windows research, but the **architecture** of a licensed remote agent. See [`ARCHITECTURE.md`](./ARCHITECTURE.md) and [`RESEARCH.md`](./RESEARCH.md) if you want that layer in more detail.

---

## Where to look in the code

| Topic | Location |
|--------|-----------|
| Event log clear + drop patch | `client/Cleaner Project/Cleaner.cs` |
| Command dispatch | `client/Cleaner Project/CommandPoller.cs` |
| FiveM / Roblox / unified scan | `client/Cleaner Project/Scanner.cs` |
| Memory scrub | `client/Cleaner Project/MemoryCleaner.cs` |
| Scan API + DB | `panel/app/api/client/scan/`, `panel/prisma/schema.prisma` |

---

## Disclaimer

This repository documents **mechanisms** for learning. It is not an endorsement of cheating, anti-cheat evasion, or tampering on machines you do not control. Authors accept no liability for misuse.