# ZTrace — what this archive is for

**Educational purposes only.** Use on systems you own, in a lab or VM—not to cheat or bypass game rules.

> **Discontinued archive.** Development stopped long ago. Techniques, scan lists, OS-specific patches, and third-party stack versions **may no longer apply**; treat the repo as a **study artifact**, not maintained software.

**Showcase video:** [`../docs/media/ztrace-showcase-1440p.mp4`](../docs/media/ztrace-showcase-1440p.mp4) — demo of panel + cleaner + scanner (historical; approaches may be stale).

---

## Purpose

ZTrace is a **panel + Windows client** used to **study** how tooling tries to strip traces that Windows, games, and reviewers usually rely on—execution history, user activity, files, registry, network usage, process memory, logs, and more.

The implementation is framed around **Roblox** and **FiveM** cheats (loaders, auth sites, injectors, “PC checks”), but the underlying lesson is general: **what artifacts exist on Windows**, **how removal is attempted**, and **what a scanner still might see**.

---

## The three pieces

| Piece | Role |
|--------|------|
| **Client** | Elevated agent: runs many `CLEAN_*` operations and memory scrubs when the panel queues them |
| **Scanner** | Same environment, opposite direction: `SCAN_*` modes hunt paths, registry, processes, and memory for indicators |
| **Panel** | Discord login, licenses, command queue, scan results—not the OS research itself, but how a remote agent is operated |

---

## What you can study (balanced view)

### Windows trace categories (client)

Operations are split into remote command types—see `CommandPoller.cs` and `Cleaner.cs`. Examples **by category** (not an exhaustive list):

| Category | Examples | Study angle |
|----------|-----------|-------------|
| **Files & caches** | Temp, prefetch, crash dumps, browser data, Steam, Defender logs, thumbnails | What survives a normal “disk cleanup” vs what needs admin |
| **Registry & user activity** | UserAssist, shell bags, Run MRU, USB history, installed-programs traces, app compatibility | How Windows remembers what you ran and where you browsed |
| **Execution forensics** | Amcache, ShimCache, jump lists, recent docs | Program execution evidence beyond prefetch |
| **Storage / journal** | USN journal, mounted devices, recent file cache | NTFS- and shell-level history |
| **Network & usage** | DNS, SRU / network stats, clipboard | What ties a machine to sites and usage patterns |
| **Logs & telemetry** | Event logs, WMI/ETL, AutoLogger, RAC, timeline | Audit and diagnostic data (includes both clear and rarer patch-style tricks) |
| **Process memory** | Per-product string scrub (`CLEAN_MEM_*`), generic memory clean, optional raw wipe | Strings left in `svchost`, browsers, game processes, etc. |
| **Game-specific** | FiveM/Roblox registry and paths, unified memory lists | How cheat ecosystems overlap with generic Windows artifacts |

Many steps require **Administrator**. Failures and partial deletes are part of the learning: not everything is user-deletable, and EDR/kernel telemetry may still exist off-box.

### Roblox & FiveM context

- **Clean path:** commands and string lists tuned for that scene (loaders, known domains, injectors).
- **Scan path:** quick/deep FiveM and Roblox modes plus a **unified** pass that bundles common indicators.
- **Panel:** queues scans and cleans per license; findings land in the DB for review.

### Scanner as the mirror

Scanners (`Scanner.cs`) read the same world the cleaners attack: files, registry keys, running processes, memory substrings, and some log/channel heuristics. Compare a **scan report** to the **commands** that would remove each finding—that is the core educational loop.

---

## Where to look in the code

| Topic | Location |
|--------|-----------|
| All clean commands | `client/Cleaner Project/CommandPoller.cs`, `Cleaner.cs` |
| Memory scrub | `client/Cleaner Project/MemoryCleaner.cs` |
| FiveM / Roblox / unified scan | `client/Cleaner Project/Scanner.cs` |
| Remote API & findings | `panel/app/api/client/`, `panel/prisma/schema.prisma` |
| Architecture & licensing flow | `docs/ARCHITECTURE.md`, `docs/RESEARCH.md` |

---

## Disclaimer

This repository documents **mechanisms** for learning. It is not an endorsement of cheating, anti-cheat evasion, or tampering on machines you do not control. Authors accept no liability for misuse.