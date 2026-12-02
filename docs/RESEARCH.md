# Research notes — ZTrace logic

> **Start here for a simple overview:** [`HIGHLIGHTS.md`](./HIGHLIGHTS.md) — Windows trace clearing (including what the OS resists), Roblox/FiveM context, and the scanner mirror.

This document explains **how and why** the system behaves the way it does, in language suitable for security coursework, blue-team labs, or software architecture study. It describes **mechanisms**, not operational playbooks for bypassing protections.

---

## 1. Problem framing

**Observation:** Windows leaves durable traces of execution—Prefetch, Amcache, ShimCache, UserAssist, shell bags, event logs, DNS cache, process memory strings, and game-specific residuals.

**Research question:** How would one architect a **centrally licensed remote agent** that (a) performs categorized artifact operations, (b) reports structured “findings” back to a server, and (c) enforces subscription and device binding?

ZeroTrace is a **reference implementation** of that architecture. Defenders can read the same code to learn **what classes of data** are targeted and **what strings/paths** scanners search for—useful for detection engineering and tabletop exercises.

---

## 2. Trust model

| Actor | Trust level | Panel assumption |
|--------|-------------|------------------|
| Discord user (browser) | Medium | Session cookie; role from DB |
| Admin | High | Can queue dangerous command types |
| Windows agent | Low | Output is sanitized; payloads are server-defined |
| Public internet | Hostile | Rate limits, constant-time auth errors |

The client is treated as **untrusted** after authentication: command **types** are fixed enums; `CUSTOM_SCRIPT` and `WIPE_MEMORY_RAW` payloads are created/admin-validated server-side, not free-form user shell input on the panel.

---

## 3. Identity and licensing logic

### 3.1 Human identity (panel)

1. User signs in with Discord OAuth (NextAuth v5).
2. User row stores `discord_id`, `username`, `avatar`, `role` (`USER` | `ADMIN`).
3. `proxy.ts` blocks `/dashboard/*` without session and `/admin/*` without `ADMIN`.

### 3.2 Machine identity (client)

**HWID** (client `HwidHelper`, panel `lib/hwid.ts`):

```text
hwid_hash = SHA-256( disk_serial ‖ motherboard_uuid ‖ primary_mac )
```

Only the **hash** is transmitted and stored. Raw serials never hit the database.

**Binding policy** (`license.hwidLocked`):

- `true` (default): first successful auth **creates** `HwidBinding`; later auths must `compareHwid` equal.
- `false`: floating license — HWID skipped entirely.

**License state machine:**

```text
ACTIVE ──(expiry passed)──► EXPIRED
ACTIVE ──(admin revoke / security violation)──► REVOKED
```

Auth endpoint auto-flips `ACTIVE` → `EXPIRED` when `expiresAt < now`.

### 3.3 Client session tokens

On successful `/api/client/auth`:

1. Generate random token; store **SHA-256 hash** in `tokens` with label `client-session`, TTL ~1 hour.
2. **Revoke** prior active client-session tokens for that license (single concurrent session intent).
3. Return **raw** token once in JSON; client caches as `Authorization: Bearer`.

Download tokens are a separate flow (dashboard-generated, used with `/api/download` and `--token` CLI flag).

**Research note:** This mirrors common API-key / session rotation patterns in B2B agents, with the twist that the agent runs at **Administrator** integrity level on Windows.

---

## 4. Command plane logic

### 4.1 Queueing (panel → DB)

Commands are rows: `licenseId`, `type` (`CommandType` enum), optional `payload` JSON, `status`, timestamps.

Users queue via dashboard; admins via admin UI or APIs. Server validates role and license ownership.

### 4.2 Polling (client ← panel)

**Adaptive backoff** (`CommandPoller.cs`):

- After commands received: next poll in **500 ms**
- Idle: start **2 s**, multiply by **1.5×** per empty poll, cap **12 s**

This reduces load while keeping latency low under burst.

**Claim semantics** (`pending/route.ts`):

- Fetch up to 10 `PENDING` commands for the license.
- For each, `updateMany` where `status = PENDING` → `EXECUTING`.
- Return **only** rows that succeeded the update (prevents double execution if two poll loops raced).

### 4.3 Execution (client)

`CommandPoller` maps `type` string → static method:

- **File/system hygiene** — `Cleaner.CleanTempFiles`, `CleanPrefetch`, browser caches, Steam, Defender logs, etc.
- **Registry / MRU** — UserAssist, shell bags, USB history, ShimCache, app compatibility flags, …
- **Event logs / ETW** — `CLEAN_EVENTLOGS`, `DROP_EVENTS` (native **wevtsvc.dll** in-process patch; see [`HIGHLIGHTS.md` §1](./HIGHLIGHTS.md#1-eventlog-eventdrop--in-process-service-patching-drop_events))
- **Network / journal** — DNS flush patterns, USN journal, SRU (`CLEAN_NETWORK_STATS`), mounted devices
- **Memory** — `MemoryCleaner` per-product string lists (`CLEAN_MEM_*`), generic `CLEAN_MEMORY`, admin `WIPE_MEMORY_RAW` with structured payload (process, pid, address/length or search string)
- **Scans** — `Scanner.*` → JSON posted to panel

Return value is coarse `success` bool; detailed text goes in `output` on POST result (truncated server-side).

### 4.4 Plans vs allowlists

`CLEANING_PROFILES` in `client/auth/route.ts` maps `PREMIUM` / `LIFETIME_PLUS` to `allowed_commands` arrays returned at auth time.

**Research gap to notice:** The client switch handles many more command types than the default profile lists—actual enforcement must also happen when **queueing** on the panel (worth verifying in your fork). This is a typical lesson in **defense in depth**: profile is advisory unless the API rejects unauthorized queue types.

---

## 5. Scanner research logic

Scanners are the **inverse** of cleaners: they **search** for indicators defenders (or “PC check” tooling) might hunt.

### 5.1 Unified memory scan (`SCAN_UNIFIED`)

`Scanner.cs` defines:

- **`GetUnifiedMemIndicators()`** — string list: licensing domains (`keyauth`, `skript.gg`, …), loader filenames, Roblox exploit names, config artifact names, etc.
- **`GetUnifiedMemTargets()`** — processes to walk: `FiveM`, `GTA5`, `CitizenFX`, `RobloxPlayerBeta`, core services (`lsass`, `dnscache`, `svchost`, …), plus optional browser processes if running.

Logic enables **SeDebugPrivilege**, opens readable process memory regions, searches for UTF-16/ASCII indicators, scores findings by severity, aggregates JSON.

**Educational use:** Build detection rules (“if these strings appear in X process, alert”) without running the cleaner.

### 5.2 Game-specific modes

- `SCAN_FIVEM_QUICK` / `SCAN_FIVEM_DEEP` — FiveM path/registry/event/memory depth tiers
- `SCAN_ROBLOX_QUICK` / `SCAN_ROBLOX_DEEP` — RobloxPlayerBeta ecosystem
- `SCAN_PROC` — process list heuristics
- `SCAN_UNIFIED` — superset memory pass

Results POST to `/api/client/scan/result`; panel stores `Scan` + `Finding` (`artifactType`, `artifact`, `group`, `severity`, `score`).

### 5.3 Symmetry with cleaners

Many `CLEAN_MEM_*` commands in `CommandPoller` mirror the same **families** as scanner indicators—designed to remove the same residual strings the scanner would flag. Studying both lists together is the core **forensics ↔ anti-forensics** lesson (for defense: assume partial wiping; correlate other telemetry).

---

## 6. Memory cleaner logic (`MemoryCleaner`)

`zerotrace()` scrubs configured substrings from named processes (e.g. `dnscache`, `svchost`, `explorer`, optionally `lsass` and browsers).

**When it runs:**

- On client startup (configurable lsass inclusion via `--no-lsass-initial-wipe`)
- On remote `CLEAN_MEMORY` / related commands
- On **exit routine** in `Program.cs` (broader browser inclusion)

**Research caution:** Writing other processes’ memory requires high privilege and can crash services (browsers, LSASS). This is why the README stresses VMs.

---

## 7. SecurityGuard (anti-analysis)

`SecurityGuard.FindForbiddenProcesses()` enumerates running processes and normalizes names/titles/exe base names against a **fragment allowlist inversion** (forbidden: `cheatengine`, `x64dbg`, `ida`, `wireshark`, `fiddler`, `procmon`, …).

If hit at startup or in the watchdog loop (`SecurityWatchdogLoop`, 1.5 s):

1. Log failure locally
2. Call `api.ReportSecurityViolationAndRevokeAsync`
3. `Environment.Exit(0)`

**Research angle:** This is **client-side integrity / anti-tamper**, trivially bypassed by killing the client or patching the list—useful for discussing limits of client-side enforcement.

---

## 8. Presence and live UI

- `PresencePingLoop` — lightweight API ping every 5 s (panel-side online detection without DB spam).
- Command poll also calls `markClientHeartbeat` — in-memory map on the panel for “live” admin views.

---

## 9. Download and distribution logic

1. User creates token on dashboard (hashed in DB).
2. PowerShell example uses `Invoke-WebRequest` + `Start-Process` with `--token` (avoids `irm | iex` pattern).
3. `/api/download` validates token, license, rate limit, serves **current** `Version` file with basename-only path hardening.

Client auth can also exchange download token via `/api/client/auth/exchange` (see panel routes).

---

## 10. Exit and anti-footprint behavior

`RunExitRoutine` on console close:

1. Final `MemoryCleaner.zerotrace` (may include browsers)
2. `Cleaner.CleanTempFiles()`
3. Spawn hidden `cmd` batch: delay, delete mimikatz remnants under app dir (if present), SRU/DPS trick from legacy logic, delete host exe, delete batch

**Research note:** Self-deletion and SRU manipulation are classic **anti-forensics** topics in incident-response courses (what artifacts remain anyway: $MFT, VSS, EDR telemetry, network logs).

---

## 11. Panel security patterns (study checklist)

- Zod on API bodies; regex for license key format
- Hashed tokens; JWT client sessions with expiry
- Rate limiting (`lib/rate-limit.ts`) on auth, poll, download, login
- Audit `Log` rows with typed `LogType`
- Command output treated as text, not HTML
- `react2shell` awareness in original spec (`panel/CLAUDE.md`): no user-controlled server shell

---

## 12. Suggested lab exercises

1. **Map commands to MITRE:** Tag each `CLEAN_*` with MITRE ATT&CK (e.g. T1070, T1112) for a report.
2. **Detection homework:** From `GetUnifiedMemIndicators()`, write Sigma/YARA-style rules **for** the indicators (defender perspective).
3. **API fuzzing:** Test rate limits and HWID binding edge cases on a local panel.
4. **Diff enum drift:** Compare `prisma` `CommandType` with `CommandPoller` switch—document any mismatch.
5. **Ethics essay:** When does artifact deletion cross from “privacy hygiene” to evidence tampering?

---

## 13. What this repo is not

- Not a maintained security product
- Not a guide to violate game ToS or laws
- Not a substitute for authorized forensics training

Use it to **read**, **diagram**, and **debate** architecture—not to deploy against live anti-cheat or third-party systems.