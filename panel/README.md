# ZeroTrace Panel (Educational)

A **Next.js 16** web control panel in the [ZeroTrace monorepo](../README.md). Pairs with the Windows client in [`../client`](../client). Shared **for research and education**—see [`../docs/RESEARCH.md`](../docs/RESEARCH.md).

## Disclaimer

- Use only on **systems you own** or have **explicit written permission** to test.
- Many client operations require **Administrator** rights and can destroy forensic data or break Windows features.
- The authors are not responsible for misuse. **Do not** use this stack to cheat, evade anti-cheat, or violate law or contracts.

## What this project is

ZeroTrace Panel is the **server-side half** of a license-gated, command-driven Windows agent:

| Concern | Implementation |
|--------|------------------|
| User login | Discord OAuth via **NextAuth v5** |
| Licenses | Keys, plans, expiry, HWID lock, revoke |
| Client auth | License or download token → short-lived JWT |
| Remote control | Queue `CommandType` jobs; client polls and reports results |
| Distribution | Token-gated `/api/download` serves the current client build |
| Admin | Users, licenses, versions, scans, logs |

The matching **.NET Framework 4.8 client** lives in [`../client`](../client).

## What is in the repo

```
app/
  (auth)/login/          Discord sign-in
  (dashboard)/           User: license, tokens, commands, configs
  (admin)/               Admin: licenses, versions, live clients, scans
  api/
    auth/[...nextauth]/  Session
    client/              Agent: auth, ping, commands, scan results
    dashboard/           User APIs (redeem, commands, tokens, live)
    admin/               Admin CRUD
    download/            Client binary download
    configs/             Saved command/config payloads
components/              shadcn/ui + admin widgets
lib/                     auth, db, tokens, hwid, rate-limit, wipe helpers
prisma/schema.prisma     MySQL data model
proxy.ts                 Route protection (Next.js 16; replaces middleware)
env.example              Required environment variables
```

Notable domain models: `User`, `License`, `HwidBinding`, `Token`, `Command`, `Version`, `Download`, `Log`, `Scan`, `Finding`, `ConfigPayload`.

Command types cover file/registry/event-log cleanup, memory-oriented operations, scanners (`SCAN_FIVEM_*`, `SCAN_ROBLOX_*`, etc.), `WIPE_MEMORY_RAW`, and `CUSTOM_SCRIPT` (admin-only, DB-backed—never raw user shell input).

See `CLAUDE.md` for the original product/spec notes (architecture, security mitigations, schema).

## How it works (architecture)

```mermaid
sequenceDiagram
  participant User as Browser (Discord user)
  participant Panel as Next.js Panel
  participant DB as MySQL (Prisma)
  participant Agent as Windows Client

  User->>Panel: OAuth login
  Panel->>DB: Session + license row
  User->>Panel: Queue command / generate token
  Agent->>Panel: POST /api/client/auth (license + HWID hash)
  Panel->>DB: Validate, bind HWID if locked
  Panel-->>Agent: Bearer JWT + allowed_commands profile
  loop Adaptive poll
    Agent->>Panel: GET commands/pending
    Panel-->>Agent: Pending Command[]
    Agent->>Agent: Run Cleaner.* / Scanner.*
    Agent->>Panel: POST commands/:id/result
  end
```

**HWID:** Client sends `SHA-256(disk serial + motherboard UUID + primary MAC)` only—raw hardware strings are not stored.

**Tokens:** Download and API tokens are hashed (SHA-256) in the database; raw values are shown once at creation.

**Rate limiting:** In-memory (or Upstash) limits on auth, polling, and download endpoints.

## Prerequisites

- **Node.js** 20+ (Next.js 16)
- **MySQL** 8+
- **Discord application** (OAuth2 redirect to `{NEXTAUTH_URL}/api/auth/callback/discord`)
- Directory for uploaded client binaries (`UPLOAD_DIR`)

## Setup (local)

1. Copy environment file:

   ```bash
   cp env.example .env.local
   ```

2. Fill in `DATABASE_URL`, `NEXTAUTH_*`, `DISCORD_*`, `TOKEN_SECRET`, `UPLOAD_DIR`, and `NEXT_PUBLIC_APP_URL`.

3. Install and prepare the database:

   ```bash
   npm install
   npm run db:generate
   npm run db:push
   ```

4. Run the dev server:

   ```bash
   npm run dev
   ```

5. Open `http://localhost:3000`, sign in with Discord, and promote your user to `ADMIN` in the `users` table (first-time bootstrap).

6. In **Admin → Versions**, upload a built client `.exe` and mark it **current**.

## Pointing the client at your panel

The sample client defaults to a production URL in `ZeroTraceApi.cs`. For your deployment, change `PanelUrl` in the client project to your `NEXT_PUBLIC_APP_URL` (or add configuration) and rebuild the client.

## User workflow (high level)

1. Admin creates a license (plan, optional expiry, HWID lock).
2. User redeems the key on the dashboard (Discord account linked).
3. User creates a **download token** and copies the generated PowerShell one-liner (uses `Invoke-WebRequest` + `Start-Process`, not `irm | iex`).
4. Client runs elevated, authenticates, polls commands, and reports output (truncated server-side).

## Security notes (for learners)

- Zod validation on API inputs; no user-controlled paths to shell execution on the server.
- `proxy.ts` enforces session (and admin role) before dashboard/admin routes.
- Command output from the agent is treated as **untrusted** when displayed.
- Never commit `.env.local` or real webhook URLs.

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Development server |
| `npm run build` / `start` | Production |
| `npm run db:studio` | Prisma GUI |
| `npm run lint` | ESLint |

## License

Educational / reference release. Add your own license file if you redistribute. No warranty.