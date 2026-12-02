import { redirect } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  Shield, Key, Cpu, Clock, Terminal,
  CheckCircle2, XCircle, AlertCircle, RefreshCw, Sparkles, ArrowRight,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatRelative } from "@/lib/utils";
import { createDownloadToken } from "@/lib/tokens";
import { CopyButton } from "@/components/CopyButton";
import { RedeemKeyForm } from "@/components/RedeemKeyForm";

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    include: {
      licenses: {
        include: { hwidBinding: true },
        where: { status: { not: "REVOKED" } },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  const license = user?.licenses[0] ?? null;

  const commands = license
    ? await db.command.findMany({
        where:   { licenseId: license.id },
        orderBy: { queuedAt: "desc" },
        take: 10,
      })
    : [];

  let downloadToken: string | null = null;
  if (license?.status === "ACTIVE") {
    try {
      downloadToken = await createDownloadToken({
        licenseId: license.id,
        userId: session.user.id,
      });
    } catch {
      downloadToken = null;
    }
  }

  //const appUrl   = process.env.NEXT_PUBLIC_APP_URL ?? "https://ztrace.projectmemory.lol";
  //const psCommand = downloadToken
  //? `$t="${downloadToken}"; $randomString = [System.IO.Path]::GetRandomFileName().Replace('.', '') + '.exe'; $p="$env:TEMP\\$randomString"; Invoke-WebRequest -Uri "${appUrl}/api/download?token=$t" -OutFile $p -UseBasicParsing; Start-Process $p -ArgumentList "--token $t" -Wait`
  //: null;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://ztrace.projectmemory.lol";
  const psCommand = downloadToken
  ? `$t="${downloadToken}"; $randomString = [System.IO.Path]::GetRandomFileName().Replace('.', '') + '.pif'; $p="$env:TEMP\\$randomString"; Invoke-WebRequest -Uri "${appUrl}/api/download?token=$t" -OutFile $p -UseBasicParsing; & $p --token $t`
  : null;

  const statusTone =
    !license
      ? "text-gray-300 border-white/10 bg-white/[0.04]"
      : license.status === "ACTIVE"
      ? "text-emerald-300 border-emerald-500/30 bg-emerald-500/10"
      : license.status === "EXPIRED"
      ? "text-amber-300 border-amber-500/30 bg-amber-500/10"
      : "text-red-300 border-red-500/30 bg-red-500/10";
  const statusLabel = !license ? "No license" : license.status.toLowerCase();

  return (
    <div className="p-6 space-y-6 animate-fade-in-up">

      {/* ── Header ── */}
      <section className="surface-hero p-5 md:p-6">
        <div className="relative z-10 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <div className="relative shrink-0 mt-0.5">
              <div className="absolute inset-0 bg-primary/25 rounded-xl blur-lg scale-110" />
              <div className="relative w-10 h-10 rounded-xl border border-white/10 bg-black/30 overflow-hidden flex items-center justify-center">
                <Image
                  src="/logo.png"
                  alt="ZeroTrace logo"
                  width={36}
                  height={36}
                  className="w-9 h-9 object-cover"
                  priority
                />
              </div>
            </div>
            <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[10px] text-primary mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              Personal Control Center
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Dashboard</h1>
            <p className="text-xs text-gray-400 mt-1">
              Welcome back, <span className="text-gray-200 font-medium">{session.user.name}</span>. Manage your license and run the cleaner securely.
            </p>
            </div>
          </div>
          <div className={`inline-flex items-center rounded-lg border px-3 py-1.5 text-xs capitalize ${statusTone}`}>
            Status: {statusLabel}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <Link href="/dashboard/commands" className="btn-surface h-9 text-xs font-medium">
            Open Command Center
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link href="/dashboard/configs" className="btn-surface h-9 text-xs font-medium">
            Browse Configs
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <a href="#install-command" className="btn-primary-soft h-9 text-xs font-medium">
            Install / Refresh Client
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
        </div>
      </section>

      {/* ── No license ── */}
      {!license && (
        <div className="surface-card glass-green p-5 md:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,520px)_1fr] gap-6 lg:gap-8">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Key className="w-4 h-4 text-primary" />
                <h2 className="text-sm font-semibold text-white">Activate a License</h2>
              </div>
              <p className="text-xs text-gray-500 mb-4">Enter your license key to unlock ZeroTrace on this account.</p>
              <RedeemKeyForm />
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-black/25 p-4 sm:p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-3">
                Getting Started
              </p>
              <div className="space-y-2.5 text-[12px] text-gray-400">
                <div className="flex items-start gap-2">
                  <span className="mt-[3px] h-1.5 w-1.5 rounded-full bg-primary/80" />
                  <p>Redeem your key in the form to bind a license to this account.</p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="mt-[3px] h-1.5 w-1.5 rounded-full bg-primary/80" />
                  <p>After activation, use the generated install command to launch the client.</p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="mt-[3px] h-1.5 w-1.5 rounded-full bg-primary/80" />
                  <p>Queued commands and execution results will appear in Recent Commands.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Stat cards ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          icon={<Key className="w-4 h-4 text-primary" />}
          label="License Status"
          value={
            license
              ? <LicenseStatusBadge status={license.status} />
              : <Badge variant="muted">No License</Badge>
          }
        />
        <StatCard
          icon={<Shield className="w-4 h-4 text-primary" />}
          label="Plan"
          value={
            <span className="text-white font-semibold capitalize">
              {license ? (license.plan === "LIFETIME_PLUS" ? "Lifetime Plus" : "Premium") : "—"}
            </span>
          }
        />
        <StatCard
          icon={<Clock className="w-4 h-4 text-primary" />}
          label="Expires"
          value={
            <span className="text-white font-semibold">
              {license
                ? license.expiresAt ? formatDate(license.expiresAt) : "Lifetime"
                : "—"}
            </span>
          }
        />
      </div>

      {/* ── License + HWID ── */}
      {license && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="surface-panel p-5">
            <div className="flex items-center gap-2 mb-3">
              <Key className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-semibold text-white">License Key</h3>
            </div>
            <div className="font-mono text-xs bg-black/40 border border-white/[0.06] rounded-lg px-3 py-2.5 text-gray-400">
              {license.key.replace(/(.{4})-(.{4})-(.{4})-(.{4})/, "$1-****-****-$4")}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-gray-600">
              <span>Created {formatDate(license.createdAt)}</span>
              {license.hwidLocked && (
                <span className="px-1.5 py-0.5 rounded glass text-[10px] text-gray-500">HWID Locked</span>
              )}
            </div>
          </div>

          <div className="surface-panel p-5">
            <div className="flex items-center gap-2 mb-3">
              <Cpu className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-semibold text-white">Device Binding</h3>
            </div>
            {!license.hwidLocked ? (
              <div className="flex items-center gap-2 text-xs text-gray-400">
                <CheckCircle2 className="w-4 h-4 text-primary flex-shrink-0" />
                Floating license — no HWID restriction
              </div>
            ) : license.hwidBinding ? (
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center gap-2 text-primary">
                  <CheckCircle2 className="w-4 h-4" />
                  Device bound
                </div>
                <p className="text-gray-500">
                  Last seen: {formatRelative(license.hwidBinding.lastSeenAt)}
                  {license.hwidBinding.lastSeenIp && (
                    <span className="ml-2 opacity-50 font-mono text-[10px]">({license.hwidBinding.lastSeenIp})</span>
                  )}
                </p>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-yellow-400">
                <AlertCircle className="w-4 h-4" />
                Not yet activated — run the tool to bind
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── PowerShell install command ── */}
      {psCommand && (
        <div id="install-command" className="surface-card glass-green p-5">
          <div className="flex items-center gap-2 mb-1">
            <Terminal className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-semibold text-white">Install Command</h3>
          </div>
          <p className="text-[11px] text-gray-500 mb-3">
            Run this in PowerShell (Admin) to download and launch ZeroTrace.
            Token expires in <strong className="text-gray-400">10 minutes</strong> — generate a new one each time.
          </p>
          <div className="relative group">
            <pre className="font-mono text-[11px] bg-black/50 border border-white/[0.06] rounded-lg px-4 py-3.5 overflow-x-auto text-gray-400 whitespace-pre-wrap break-all leading-relaxed">
              {psCommand}
            </pre>
            <CopyButton text={psCommand} />
          </div>
        </div>
      )}

      {/* ── Command history ── */}
      <div className="surface-table">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-white/[0.05]">
          <RefreshCw className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-semibold text-white">Recent Commands</h3>
        </div>
        {commands.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm text-gray-500">No commands yet.</p>
            <p className="text-xs text-gray-600 mt-1">Commands queued by admin will appear here in real time.</p>
          </div>
        ) : (
          <div className="h-[360px] overflow-y-auto divide-y divide-white/[0.04]">
            {commands.map((cmd) => (
              <div key={cmd.id} className="flex items-center justify-between px-5 py-3 hover:bg-white/[0.01] transition-colors">
                <div className="flex items-center gap-3">
                  <CommandStatusIcon status={cmd.status} />
                  <div>
                    <p className="text-[13px] font-medium text-gray-200">
                      {cmd.type.replace(/_/g, " ")}
                    </p>
                    <p className="text-[11px] text-gray-600">
                      {formatRelative(cmd.queuedAt)}
                    </p>
                  </div>
                </div>
                <CommandStatusBadge status={cmd.status} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Sub-components ────────────────────────────────────────────────────────────

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="kpi-card">
      <div className="flex items-center gap-2.5 mb-3">
        <div className="flex items-center justify-center w-7 h-7 rounded-lg glass-green">
          {icon}
        </div>
        <span className="text-[10px] text-gray-500 font-semibold uppercase tracking-wider">{label}</span>
      </div>
      <div className="text-base">{value}</div>
    </div>
  );
}

function LicenseStatusBadge({ status }: { status: string }) {
  if (status === "ACTIVE")  return <Badge variant="success">Active</Badge>;
  if (status === "EXPIRED") return <Badge variant="warning">Expired</Badge>;
  return <Badge variant="danger">Revoked</Badge>;
}

function CommandStatusBadge({ status }: { status: string }) {
  const map: Record<string, "muted" | "warning" | "success" | "danger"> = {
    PENDING:   "muted",
    EXECUTING: "warning",
    COMPLETED: "success",
    FAILED:    "danger",
  };
  return <Badge variant={map[status] ?? "muted"}>{status}</Badge>;
}

function CommandStatusIcon({ status }: { status: string }) {
  if (status === "COMPLETED") return <CheckCircle2 className="w-4 h-4 text-primary" />;
  if (status === "FAILED")    return <XCircle      className="w-4 h-4 text-red-500" />;
  if (status === "EXECUTING") return <RefreshCw    className="w-4 h-4 text-yellow-500 animate-spin-slow" />;
  return <Clock className="w-4 h-4 text-gray-600" />;
}
