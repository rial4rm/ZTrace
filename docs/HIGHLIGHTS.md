# ZTrace — technical highlights (research)

Curated **mechanisms** in this archive that are worth studying in security, IR, or OS internals courses. Descriptions are for **defensive awareness** and architecture literacy—not step-by-step misuse.

---

## 1. EventLog `event::drop` — in-process service patching (`DROP_EVENTS`)

**Where:** `client/Cleaner Project/Cleaner.cs` — `RunMimikatzEventDropAsync()`, `NativePatchEventLogDrop()`

**What it does (conceptually):**

Mimikatz’s `event::drop` stops **new** Windows Event Log records from being committed while the patch is active, by patching code inside the **Event Log service** (`EventLog` / `wevtsvc.dll` hosted in `svchost`), not by merely clearing `.evtx` files.

**Implementation flow:**

1. Resolve **EventLog** service PID via SCM (`GetServicePid`).
2. `OpenProcess` on the service host with VM read/write/execute rights.
3. Locate **`wevtsvc.dll`** in that process; read the full module image with `ReadProcessMemory`.
4. **Phase 1 — signature table:** Byte patterns derived from Mimikatz’s `kuhl_m_event.c`, keyed by **OS build** (`GetRealOsBuild`). On match, write **`0xC3` (RET)** at the function prologue so the logging path returns without persisting events.
5. **Untrusted patterns** (e.g. Win11 24H2 / Server 2022 additions): extra gates — must sit at a **function boundary**, prologue must contain a **CALL** within ~60 bytes, then **live verify** (`VerifyPatchBlocking`) by attempting a test write; on failure, **restore** the original byte before trying the next candidate.
6. **Phase 2 — brute force:** If no pattern matches, scan function boundaries in the DLL, patch+verify+restore in a loop until one candidate blocks logging (logs timing and candidate dumps for future pattern tables).
7. After successful patch, run **`CleanEventLogsAsync()`** to clear **residual** events (including `1102` / `104` “log cleared” records that may have been written around the patch window).

**Why defenders care:**

- **Clearing logs** (`CLEAN_EVENTLOGS` via `EventLogSession.ClearLog`) leaves obvious **1102/104** evidence; scouts in `Scanner.cs` flag “audit_log_cleared” / “event_log_cleared” as **high** severity.
- **Drop** attacks aim to operate **during** activity so fewer records exist to clear afterward—detection shifts to **service integrity** (unexpected `wevtsvc.dll` code changes), **ETW/EDR**, **network/SIEM**, and **patch/verify timing** anomalies—not only “was the log wiped.”
- Requires **Administrator** + ability to open the EventLog `svchost` process—same class of risk as any cross-process code modification.

**Related command:** Panel enum `DROP_EVENTS` → `CommandPoller` → `RunMimikatzEventDropAsync()`. No external `mimikatz.exe` is required for this path (native C# port).

---

## 2. Bulk event log clearing (`CLEAN_EVENTLOGS`)

**Where:** `Cleaner.CleanEventLogsAsync()`

Enumerates all channels via `EventLogSession.GlobalSession.GetLogNames()`, then parallel `ClearLog(name)` per channel. Reports cleared/skipped counts (some channels fail without extra privilege).

**Research tie-in:** Pair with scanner checks for Security **1102**, System/Application **104**, and suspiciously **low event counts** per channel (`Scanner.cs` unified/deep scan paths).

---

## 3. Scanner as “PC check” mirror (`SCAN_*`)

**Where:** `client/Cleaner Project/Scanner.cs`

| Mode | Intent |
|------|--------|
| `SCAN_FIVEM_*` | FiveM/GTA/CitizenFX artifacts (paths, registry, events, memory) |
| `SCAN_ROBLOX_*` | RobloxPlayerBeta ecosystem |
| `SCAN_UNIFIED` | Broad memory indicator list (licensing domains, loader names, exploit brands) across game + system processes |
| `SCAN_PROC` | Process heuristics |

**Event log intelligence (examples):**

- Defender-related event IDs in channels  
- Execution events  
- Per-channel counts; heuristic **“possibly_cleared”** when counts are very low  
- Recent **1102** (audit cleared) / **104** (log cleared) with context  

Findings serialize to JSON → `ZeroTraceApi.PostScanResultAsync` → panel `Scan` / `Finding` rows for the UI.

**Educational angle:** The same strings in `GetUnifiedMemIndicators()` often have matching **`CLEAN_MEM_*`** removal commands—study **detection ↔ removal** symmetry.

---

## 4. Cross-process memory scrub (`MemoryCleaner`, `WIPE_MEMORY_RAW`)

**Where:** `MemoryCleaner.cs`, `CommandPoller` cases, `panel/lib/wipe-memory-raw.ts`

- Scrub **literal strings** (panel URL, product name, cheat-family markers) from `dnscache`, `svchost`, `explorer`, optional **`lsass`**, browsers.
- Admin **`WIPE_MEMORY_RAW`**: validated JSON payload — raw address/length or **search string** in a named process/PID.

Demonstrates **SeDebugPrivilege**, `VirtualProtectEx`, `WriteProcessMemory` usage and why EDR hooks **cross-process memory writes**.

---

## 5. Execution artifact surface (`Cleaner.cs` catalog)

High-signal categories students often map to forensics labs:

| Command family | Windows artifact (examples) |
|----------------|----------------------------|
| `CLEAN_PREFETCH`, `CLEAN_AMCACHE`, `CLEAN_SHIMCACHE` | Execution history |
| `CLEAN_USER_ASSIST`, `CLEAN_SHELL_BAGS`, `CLEAN_RUNMRU` | User activity / folder access |
| `CLEAN_USB_*` | USB attachment history |
| `CLEAN_USN_JOURNAL` | NTFS change journal |
| `CLEAN_NETWORK_STATS` | SRU store via DPS stop + `sru\*` delete (also referenced on client exit) |
| `CLEAN_EVENTLOGS` / `DROP_EVENTS` | Classic + advanced log tampering |
| `CLEAN_DEFENDER`, `CLEAN_WMI_LOGS`, `CLEAN_ETL_LOGS` | Security product / telemetry files |

`CLEAN_ALL` in `CommandPoller` orders steps (e.g. network flush before memory) to reduce inconsistent state mid-run.

---

## 6. Client anti-analysis (`SecurityGuard`)

Forbidden process name/title fragments (debuggers, sniffers, Procmon, etc.). On hit: report to panel **`/api/client/security/violation`**, revoke license server-side, exit.

Shows **client-side enforcement limits**—trivial to bypass if the attacker controls the machine; still useful as a case study in “agent self-defense.”

---

## 7. Control plane (panel) highlights

| Feature | File / area | Note |
|---------|-------------|------|
| HWID bind | `app/api/client/auth/route.ts` | SHA-256 only at rest |
| Command claim | `commands/pending/route.ts` | Transactional PENDING→EXECUTING |
| Raw memory wipe validation | `lib/wipe-memory-raw.ts` | Zod schema; admin payloads only |
| Rate limits | `lib/rate-limit.ts` | Auth, poll, download |
| Live presence | `lib/client-presence.ts` | In-memory heartbeats from poll/ping |

Full narrative: [`RESEARCH.md`](./RESEARCH.md).

---

## 8. Exit routine footguns (`Program.RunExitRoutine`)

On shutdown: final memory scrub, temp clean, hidden batch (delayed delete of client binary, SRU/DPS cycle, best-effort cleanup of dropped tooling paths). **Research:** what still remains on disk/volume shadow/EDR backend after this runs.

---

## Suggested reading order

1. This file (highlights)  
2. [`RESEARCH.md`](./RESEARCH.md) (logic & trust model)  
3. `Cleaner.cs` → **EVENT LOGS** region (~line 731+)  
4. `Scanner.cs` → eventlog finding helpers (~1350+)  
5. `CommandPoller.cs` → `DROP_EVENTS` and `CLEAN_ALL` ordering  