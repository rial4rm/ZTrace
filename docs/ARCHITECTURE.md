# Architecture

## System context

```text
                    ┌─────────────────────────────────────┐
                    │           panel (Next.js)           │
                    │  Discord users · Admin · MySQL      │
                    └──────────────┬──────────────────────┘
                                   │ HTTPS JSON
                    ┌──────────────▼──────────────────────┐
                    │     client (.NET 4.8, elevated)     │
                    │  Poll · Execute · Scan · Report     │
                    └──────────────┬──────────────────────┘
                                   │
                    ┌──────────────▼──────────────────────┐
                    │   Windows (files · registry · RAM)  │
                    └─────────────────────────────────────┘
```

## Panel modules (selected)

| Area | Location | Responsibility |
|------|----------|----------------|
| Route guard | `panel/proxy.ts` | Session + role for `/dashboard/*`, `/admin/*` |
| Human auth | `panel/lib/auth.ts`, `app/api/auth/` | NextAuth + Discord |
| Client auth | `panel/app/api/client/auth/route.ts` | License + HWID → JWT |
| Token crypto | `panel/lib/tokens.ts`, `lib/client-auth.ts` | Hash-at-rest, bearer validation |
| Command queue | `panel/app/api/client/commands/pending/route.ts` | Claim batch, return payloads |
| Results | `panel/app/api/client/commands/[id]/result/route.ts` | Sanitized output, status |
| Scans | `panel/app/api/client/scan/result/route.ts` | Persist findings |
| Download | `panel/app/api/download/route.ts` | Token + version file serve |
| Schema | `panel/prisma/schema.prisma` | All domain types |

## Client modules (selected)

| File | Responsibility |
|------|----------------|
| `Program.cs` | Elevation, auth, watchdogs, exit routine |
| `ZeroTraceApi.cs` | HTTP, HWID, JWT cache, scan POST |
| `CommandPoller.cs` | Adaptive poll + dispatch switch |
| `Cleaner.cs` | File/registry/event/network artifact ops |
| `MemoryCleaner.cs` | String scrub in selected processes |
| `Scanner.cs` | FiveM/Roblox/unified/proc scans → JSON |
| `SecurityGuard.cs` | Forbidden process detection |
| `Logger.cs` | Console UX |

## Command lifecycle

```text
User/Admin queues command (UI or API)
        │
        ▼
  DB: status = PENDING
        │
        ▼
Client GET /commands/pending
        │
        ▼
  DB: PENDING → EXECUTING (per-row optimistic lock)
        │
        ▼
Client runs Cleaner/Scanner locally
        │
        ▼
Client POST /commands/:id/result
        │
        ▼
  DB: COMPLETED | FAILED + output (truncated)
```

Duplicate delivery is mitigated by only returning commands the poller successfully moved to `EXECUTING` in the same transaction.

## Data stores

- **MySQL** — users, licenses, HWID bindings, tokens (hashed), commands, versions, downloads, logs, scans, findings.
- **Filesystem** — current client `.exe` under `UPLOAD_DIR` (never user-controlled paths on serve).
- **In-memory (panel)** — client presence heartbeats from poll/ping (no DB write per ping).

## External dependencies

- Discord OAuth (panel login only)
- Optional Discord webhooks for audit categories (`env.example`)
- WMI + Win32 APIs on the client (no third-party auth SDK in client)