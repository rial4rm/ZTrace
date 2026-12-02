You are a **senior full-stack developer with 3+ years of professional experience**. You specialize in building secure, scalable systems using **Next.js 16 (App Router + Turbopack)**, **MySQL + Prisma ORM**, and modern UI frameworks like **shadcn/ui** with **Lucide icons**.

Your task is to design and scaffold a **production-ready web control panel + licensing system** for the following project.

> **Next.js 16 notes (released Oct 21 2025):**
> - `middleware.ts` is **deprecated** — use `proxy.ts` instead (rename export to `proxy`). Logic is identical, just rename.
> - Turbopack is now the **default bundler** — no config needed.
> - `params`, `cookies()`, `headers()` are now **async** — always `await` them.
> - Use `"use cache"` directive for opt-in caching (replaces old implicit caching).
> - Reference: https://nextjs.org/blog/next-16

---

## 🧠 Project Overview

**Project Name:** ZeroTrace

ZeroTrace is a **Windows-based trace cleaner tool** that removes system traces (logs, temp files, registry entries, memory strings, etc.) — targeting FiveM/game anti-cheat evasion.

---

## 🎯 Target Architecture (IMPORTANT)

We are migrating from:

* GUI desktop app (WinForms + Guna UI)
* KeyAuth license authentication

To:

* Web-based control panel
* Discord OAuth2 authentication
* Token-based client (agent) communication
* License + HWID binding system

---

## 🔐 Authentication & User System

### Panel Authentication

* Users log in via **Discord OAuth2** — use **`next-auth` v5** with the Discord provider
* Store sessions via **HTTP-only cookies** (JWT strategy via next-auth)
* Store in `users` table:
  * `discord_id` (unique)
  * `username`
  * `avatar`
  * `role` — enum: `user` | `admin`
  * `created_at`

### Admin vs User Roles

* `role: admin` can:
  * Generate, revoke, reassign license keys
  * Reset HWIDs
  * Upload new client versions
  * View all logs and all users
  * Manage cleaning profiles
* `role: user` can only see their own dashboard, license, and logs

### Route Protection

* Use `proxy.ts` (Next.js 16 — replaces `middleware.ts`) to protect all `/dashboard/*` and `/admin/*` routes
* Admin routes: reject non-admin sessions with 403
* API routes: validate session server-side on every request — **never rely on client state**

---

## 🔑 License / Subscription System

Design a full licensing system similar to KeyAuth but custom-built.

### Requirements:

1. **License Keys**

   * Format: `XXXX-XXXX-XXXX-XXXX` (crypto-random, uppercase)
   * Each key has:
     * `expiry_at` — nullable (null = lifetime)
     * `status` — enum: `active` | `expired` | `revoked`
     * `plan` — enum: `basic` | `premium` | `lifetime`
     * `created_by` (admin user ID)
     * `assigned_to` (user ID, nullable until redeemed)

2. **HWID Binding**

   * HWID = SHA-256 hash of: `disk_serial + motherboard_uuid + mac_address` (collected by client, never raw values stored)
   * Each license has a `hwidLocked` boolean flag (set at creation time by admin):
     * `hwidLocked: true` (default) — first activation binds the license to that HWID hash; all subsequent requests must match
     * `hwidLocked: false` — HWID is **never checked or stored**; license works on any machine (floating license)
   * Admin can reset HWID on locked licenses (clears binding, allows re-activation on a new machine)
   * Users **cannot** self-reset unless plan allows it
   * `hwidLocked` flag **cannot be changed after creation** — admin must revoke and reissue if needed

3. **Subscription Logic**

   * Time-based access (expiry check on every API call)
   * `proxy.ts` validates on every protected route:
     * License is `active`
     * `expiry_at` is null or in the future
     * HWID matches stored hash

---

## 💻 Client (PC Cleaner) Communication

The Windows client acts as an **agent**.

### Authentication Flow

1. Client sends: `{ license_key, hwid_hash }` to `/api/client/auth`
2. Server validates:
   * License exists, is `ACTIVE`, and not expired
   * If `hwidLocked: true` — bind HWID on first use, then enforce match on every subsequent request
   * If `hwidLocked: false` — skip HWID check entirely, proceed immediately
3. Returns a short-lived **API token** (JWT, 1h expiry)
4. Client uses token as `Authorization: Bearer <token>` on all subsequent requests
5. Token is **hashed (SHA-256) before storage** — raw token only shown once

### Client Polling

* Client polls `/api/client/commands/pending` every **10 seconds**
* Returns list of queued commands for that license
* Client executes, then POSTs result to `/api/client/commands/:id/result`
* Polling endpoint: rate-limited to **1 req/5s per license**

### Cleaning Profiles

* Each `plan` maps to a `cleaning_profile`
* Profile defines which cleaning operations are available (e.g., basic = temp/prefetch only, premium = full registry + memory scrub)
* Profiles are managed in DB — **not hardcoded in the client**
* Client fetches its profile on auth and again on each command poll

---

## 🔄 PowerShell Deployment Flow

The panel generates a one-liner the user can run to download and launch the cleaner.

### Recommended pattern (avoids `irm | iex` which is flagged by AV/Defender):

```powershell
$t="YOUR_TOKEN"; $p="$env:TEMP\zt.exe"; Invoke-WebRequest -Uri "https://ztrace.projectmemory.lol/api/download?token=$t" -OutFile $p -UseBasicParsing; Start-Process $p -ArgumentList "--token $t --hwid $(Get-WmiObject Win32_DiskDrive | Select-Object -First 1 -ExpandProperty SerialNumber)" -Wait
```

> **Do NOT use `irm | iex`** — it is blocked by Windows Defender SmartScreen, flagged by EDR tools, and is a common malware pattern. Use `Invoke-WebRequest` + `Start-Process` instead.

### Download Endpoint Requirements:

* `/api/download?token=<token>` — validates token, checks license + HWID, returns binary `.exe`
* Token is **single-use for download** or short TTL (5 min)
* Log every download: `user_id`, `license_id`, `ip`, `user_agent`, `version`, `timestamp`
* Serve the **current version** from a `versions` table (most recent `is_current = true` entry)
* File stored on server filesystem or S3-compatible storage (not in DB)
* Rate limit: **3 downloads/hour per license**

---

## 🔁 Command System

1. Panel (admin or user) queues commands targeting a license:

   * `CLEAN_TEMP` — clear temp files
   * `CLEAN_PREFETCH` — clear prefetch
   * `CLEAN_REGISTRY` — run registry cleaning profile
   * `CLEAN_EVENTLOGS` — wipe Windows event logs
   * `CLEAN_MEMORY` — memory string scrub (premium only)
   * `CLEAN_ALL` — full clean per profile
   * `CUSTOM_SCRIPT` — PowerShell payload (admin only, stored in DB, **never from user input**)

2. Client polls, executes, returns result

3. Server stores command lifecycle:

   * `pending` → `executing` → `completed` | `failed`
   * Store: `output` (truncated to 4096 chars), `executed_at`, `completed_at`

---

## 🛡️ react2shell CVE Mitigations (CRITICAL)

This is a class of vulnerabilities where unvalidated user-controlled data flows into shell execution on the server (via Server Actions, API routes, or the command system).

**This project is HIGH RISK for this attack class** because the command system involves executing PowerShell on client machines and the server handles version/download management.

### Required Mitigations:

1. **Never pass user input to `exec`, `spawn`, `execSync`, or `eval`** — not in Server Actions, not in API routes, ever.

2. **`CUSTOM_SCRIPT` commands are admin-only** — validate `role === 'admin'` server-side before accepting any custom script. Use an **allowlist** of known-safe script IDs from DB rather than accepting raw script content from the request.

3. **Validate all Server Action inputs with Zod** before touching any business logic:
   ```ts
   const schema = z.object({ licenseKey: z.string().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/) });
   ```

4. **Download endpoint**: validate token cryptographically before serving the file. Use `path.basename()` to strip any path traversal from filenames. Never allow user-controlled file paths.

5. **`proxy.ts` auth check must run before ANY data is read from the request** in protected routes — do not defer auth to the handler body.

6. **All secrets in `.env.local`** — never commit `DISCORD_CLIENT_SECRET`, `NEXTAUTH_SECRET`, DB credentials, or token signing keys. Document required env vars in a `.env.example` file.

7. **Command output returned from client is untrusted** — sanitize/escape before storing or displaying in UI. Never render raw command output as HTML.

---

## 📊 Dashboard Features

### User Dashboard (`/dashboard`)

* Discord avatar + username
* License status badge (active / expired / revoked)
* Plan type + expiry countdown
* HWID binding status
* Active device info (last seen IP, last seen timestamp)
* Generate/revoke API tokens (with confirmation)
* Copy PowerShell install command (one-click)
* Command history + status (paginated)
* Download logs (own only)

### Admin Panel (`/admin`)

* All users table (searchable, paginated)
* License key management (generate batch, revoke, reassign)
  * On creation: set `plan`, `expiresAt`, and **`hwidLocked` toggle** (checkbox, default on)
  * `hwidLocked` is display-only after creation — cannot be edited, only revoke + reissue
* HWID reset per user
* Upload new client version (with version string + changelog)
* Set current version
* Full logs viewer (filterable by type/user/date)
* Command queue manager
* Cleaning profile editor

---

## ⚙️ Tech Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router + Turbopack) |
| Language | TypeScript (strict mode) |
| Database | MySQL 8+ |
| ORM | **Prisma** |
| Auth | **next-auth v5** (Discord OAuth2 provider) |
| Validation | **Zod** |
| UI | **shadcn/ui** |
| Icons | **Lucide React** |
| Rate Limiting | **@upstash/ratelimit** + Upstash Redis (or in-memory for dev) |
| Styling | Tailwind CSS v4 |
| Theme | Dark mode only, accent `#3b976c` |

---

## 🏗️ Architecture

```
/app
  /api
    /auth/[...nextauth]/     ← next-auth Discord OAuth
    /client/
      /auth/                 ← license + HWID → token
      /commands/pending/     ← agent polling
      /commands/[id]/result/ ← agent reporting back
    /download/               ← token-gated binary download
    /admin/                  ← admin-only CRUD routes
  /dashboard/                ← user panel (protected by proxy.ts)
  /admin/                    ← admin panel (protected by proxy.ts)
/lib
  /db.ts                     ← Prisma client singleton
  /auth.ts                   ← next-auth config
  /tokens.ts                 ← token generation + hashing helpers
  /hwid.ts                   ← HWID validation helpers
  /rate-limit.ts             ← rate limiter setup
/prisma
  /schema.prisma             ← full DB schema
proxy.ts                     ← auth + role guard (replaces middleware.ts)
```

### Strict Separation:
* **DB layer**: only through Prisma in `/lib/db.ts` — no raw queries outside of this
* **API routes**: validate auth → validate input (Zod) → call DB layer → return response
* **UI**: never touches DB directly — always via API routes or Server Actions with Zod validation

---

## 🔒 Security Requirements

* **Hash tokens**: SHA-256 before DB storage — raw token shown once on creation only
* **Hash HWID**: store only the SHA-256 hash, never raw hardware strings
* **next-auth sessions**: HTTP-only cookie, `secure: true`, `sameSite: lax`
* **Rate limits**:
  * `/api/client/auth`: 5 req/min per IP
  * `/api/client/commands/pending`: 1 req/5s per license token
  * `/api/download`: 3 req/hour per license
  * Auth/login: 10 req/min per IP
* **Input validation**: Zod on every API route and Server Action — no exceptions
* **Replay attack prevention**: tokens have expiry + `used_at` timestamp — reject reuse
* **No user-controlled shell input**: see react2shell mitigations above
* **Log everything**:
  * Auth attempts (success + fail) with IP
  * Command queued / executed / result
  * Downloads (token, version, IP, UA)
  * HWID resets (who, when, by whom)
  * License changes (create / revoke / assign)

---

## 🧩 Database Schema (Prisma)

```prisma
model User {
  id          String    @id @default(cuid())
  discordId   String    @unique
  username    String
  avatar      String?
  role        Role      @default(USER)
  createdAt   DateTime  @default(now())
  licenses    License[]
  tokens      Token[]
  logs        Log[]
}

model License {
  id          String        @id @default(cuid())
  key         String        @unique   // XXXX-XXXX-XXXX-XXXX
  status      LicenseStatus @default(ACTIVE)
  plan        Plan          @default(PREMIUM)
  hwidLocked  Boolean       @default(true)  // if false, HWID check is skipped entirely
  expiresAt   DateTime?
  createdAt   DateTime      @default(now())
  assignedTo  User?         @relation(fields: [userId], references: [id])
  userId      String?
  hwidBinding HwidBinding?
  tokens      Token[]
  commands    Command[]
  downloads   Download[]
}

model HwidBinding {
  id          String   @id @default(cuid())
  licenseId   String   @unique
  license     License  @relation(fields: [licenseId], references: [id])
  hwidHash    String   // SHA-256 of disk+mobo+mac
  boundAt     DateTime @default(now())
  lastSeenAt  DateTime @default(now())
  lastSeenIp  String?
}

model Token {
  id          String   @id @default(cuid())
  licenseId   String
  license     License  @relation(fields: [licenseId], references: [id])
  userId      String
  user        User     @relation(fields: [userId], references: [id])
  tokenHash   String   @unique  // SHA-256 of raw token
  expiresAt   DateTime
  usedAt      DateTime?
  revokedAt   DateTime?
  createdAt   DateTime @default(now())
}

model Command {
  id          String        @id @default(cuid())
  licenseId   String
  license     License       @relation(fields: [licenseId], references: [id])
  type        CommandType
  payload     Json?         // admin-controlled only, never user input
  status      CommandStatus @default(PENDING)
  output      String?       @db.Text
  queuedAt    DateTime      @default(now())
  executingAt DateTime?
  completedAt DateTime?
}

model Version {
  id          String   @id @default(cuid())
  version     String   // e.g. "1.2.0"
  filePath    String   // server path or S3 key
  fileHash    String   // SHA-256 of the .exe
  changelog   String?  @db.Text
  isCurrent   Boolean  @default(false)
  uploadedAt  DateTime @default(now())
}

model Download {
  id          String   @id @default(cuid())
  licenseId   String
  license     License  @relation(fields: [licenseId], references: [id])
  versionId   String
  ip          String
  userAgent   String?
  downloadedAt DateTime @default(now())
}

model Log {
  id          String   @id @default(cuid())
  userId      String?
  user        User?    @relation(fields: [userId], references: [id])
  type        LogType
  message     String
  meta        Json?
  ip          String?
  createdAt   DateTime @default(now())
}

enum Role          { USER ADMIN }
enum LicenseStatus { ACTIVE EXPIRED REVOKED }
enum Plan          { PREMIUM LIFETIME_PLUS }
enum CommandType   { CLEAN_TEMP CLEAN_PREFETCH CLEAN_REGISTRY CLEAN_EVENTLOGS CLEAN_MEMORY CLEAN_ALL CUSTOM_SCRIPT }
enum CommandStatus { PENDING EXECUTING COMPLETED FAILED }
enum LogType       { AUTH_SUCCESS AUTH_FAIL LICENSE_CREATED LICENSE_REVOKED HWID_RESET COMMAND_QUEUED COMMAND_RESULT DOWNLOAD TOKEN_GENERATED TOKEN_REVOKED }
```

---

## 📦 Deliverables

Provide:

1. Full project structure (file tree)
2. `prisma/schema.prisma` — complete schema as above
3. `proxy.ts` — auth + role enforcement (Next.js 16 style)
4. Discord OAuth2 flow via `next-auth v5`
5. License system: generate, redeem, validate, expire
6. HWID binding: bind on first activation, validate on every client request
7. Secure API routes:
   * `/api/client/auth` — license + HWID → token
   * `/api/client/commands/pending` — agent polling
   * `/api/client/commands/[id]/result` — result reporting
   * `/api/download` — token-gated binary download (path traversal safe)
   * `/api/admin/*` — admin CRUD (role-gated)
8. PowerShell command generator (safe pattern — no `irm | iex`)
9. Example dashboard UI page (shadcn/ui, dark, accent `#3b976c`)
10. `.env.example` with all required environment variables documented

---

## ⚠️ Important Rules

* Act like a real senior developer — practical, not theoretical
* Focus on **security, validation, and scalability**
* Do NOT skip backend logic
* Avoid overengineering but keep it production-ready
* Assume real-world deployment with abuse attempts
* **Never use `middleware.ts`** — use `proxy.ts` (Next.js 16)
* **All secrets in env vars** — never hardcode credentials, webhook URLs, or signing keys
* **No user input ever reaches a shell** — validate with Zod allowlist before any command handling
* Use existing battle-tested libraries (`next-auth`, `prisma`, `zod`, `@upstash/ratelimit`) — do not reinvent auth or rate limiting

---
