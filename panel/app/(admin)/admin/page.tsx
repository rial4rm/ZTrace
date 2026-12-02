import { db } from "@/lib/db";
import Link from "next/link";
import {
  Key,
  Users,
  Download,
  ScrollText,
  TrendingUp,
  Terminal,
  AlertTriangle,
  Clock3,
  ShieldCheck,
  Zap,
  ArrowRight,
  UserCog,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatRelative } from "@/lib/utils";

export default async function AdminOverviewPage() {
  const now = new Date();
  const expiresSoonDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const failedWindow = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const offlineWindow = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);

  const [
    totalUsers,
    totalLicenses,
    activeLicenses,
    pendingCommands,
    expiringSoon,
    failedRecent,
    staleBindings,
    recentLogs,
    currentVersion,
  ] = await Promise.all([
    db.user.count(),
    db.license.count(),
    db.license.count({ where: { status: "ACTIVE" } }),
    db.command.count({ where: { status: "PENDING" } }),
    db.license.count({
      where: {
        status: "ACTIVE",
        expiresAt: { not: null, lte: expiresSoonDate, gte: now },
      },
    }),
    db.command.count({
      where: {
        status: "FAILED",
        completedAt: { gte: failedWindow },
      },
    }),
    db.hwidBinding.count({
      where: {
        lastSeenAt: { lt: offlineWindow },
        license: { status: "ACTIVE" },
      },
    }),
    db.log.findMany({
      orderBy: { createdAt: "desc" },
      take: 24,
      include: { user: { select: { username: true } } },
    }),
    db.version.findFirst({ where: { isCurrent: true } }),
  ]);

  return (
    <div className="p-6 space-y-6 animate-fade-in-up">
      <section className="surface-hero p-5 md:p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Admin Overview</h1>
            <p className="text-sm text-gray-400">System health, queue pressure, and operational signals.</p>
          </div>
          <div className="glass rounded-xl px-3 py-2 text-[11px] text-muted-foreground inline-flex items-center gap-2">
            <TrendingUp className="w-3.5 h-3.5 text-primary" />
            Live telemetry
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard
          icon={<Users className="w-4 h-4 text-blue-400" />}
          iconClass="bg-blue-500/10 border border-blue-500/20"
          label="Total Users"
          value={totalUsers}
          valueColor="text-blue-300"
        />
        <StatCard
          icon={<Key className="w-4 h-4 text-emerald-400" />}
          iconClass="bg-primary/[0.10] border border-primary/25"
          label="Active Licenses"
          value={`${activeLicenses} / ${totalLicenses}`}
          valueColor="text-emerald-300"
        />
        <StatCard
          icon={<Terminal className="w-4 h-4 text-amber-400" />}
          iconClass="bg-amber-500/10 border border-amber-500/20"
          label="Pending Commands"
          value={pendingCommands}
          highlight={pendingCommands > 0}
          valueColor={pendingCommands > 0 ? "text-amber-300" : "text-white"}
        />
        <StatCard
          icon={<Download className="w-4 h-4 text-violet-400" />}
          iconClass="bg-violet-500/10 border border-violet-500/20"
          label="Current Version"
          value={currentVersion?.version ?? "-"}
          valueColor="text-violet-300"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 space-y-4">
          <div className="surface-panel">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-white">Needs Attention</h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <AttentionCard
                label="Expiring in 7 days"
                value={expiringSoon}
                tone={expiringSoon > 0 ? "amber" : "neutral"}
                href="/admin/licenses?status=ACTIVE"
                icon={<Clock3 className="w-3.5 h-3.5" />}
              />
              <AttentionCard
                label="Failed commands (24h)"
                value={failedRecent}
                tone={failedRecent > 0 ? "red" : "neutral"}
                href="/admin/logs?type=COMMAND_RESULT"
                icon={<Terminal className="w-3.5 h-3.5" />}
              />
              <AttentionCard
                label="Stale active bindings"
                value={staleBindings}
                tone={staleBindings > 0 ? "blue" : "neutral"}
                href="/admin/licenses?status=ACTIVE"
                icon={<ShieldCheck className="w-3.5 h-3.5" />}
              />
            </div>
          </div>

          <div className="surface-panel">
            <div className="flex items-center gap-2 mb-3">
              <Zap className="w-4 h-4 text-primary" />
              <h2 className="text-sm font-semibold text-white">Quick Actions</h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <QuickAction href="/admin/commands" title="Queue Command" description="Open command center to dispatch actions." icon={<Terminal className="w-4 h-4 text-primary" />} />
              <QuickAction href="/admin/licenses" title="Create License" description="Generate and assign new license keys fast." icon={<Key className="w-4 h-4 text-primary" />} />
              <QuickAction href="/admin/users" title="Manage Users" description="Update roles, reset HWID, and audit users." icon={<UserCog className="w-4 h-4 text-primary" />} />
            </div>
          </div>

          <div className="surface-table h-[360px] flex flex-col">
            <div className="flex items-center gap-2 px-5 py-4 border-b border-white/[0.05]">
              <ScrollText className="w-4 h-4 text-primary" />
              <h2 className="text-sm font-semibold text-white">Hot Events</h2>
              <Link href="/admin/logs" className="ml-auto text-[11px] text-primary hover:opacity-80">
                View all
              </Link>
            </div>
            {recentLogs.length === 0 ? (
              <p className="px-5 py-8 text-sm text-gray-600 text-center">No activity yet</p>
            ) : (
              <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
                {recentLogs.slice(0, 8).map((log) => (
                  <div key={log.id} className="flex items-start gap-3 px-5 py-3 hover:bg-white/[0.01] transition-colors">
                    <LogTypeBadge type={log.type} />
                    <div className="flex-1 min-w-0">
                      <p className="text-[12px] text-gray-200 truncate">{log.message}</p>
                      <p className="text-[11px] text-gray-600 mt-0.5">
                        {log.user?.username && <span className="text-primary/70 mr-2">{log.user.username}</span>}
                        {formatRelative(log.createdAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="surface-table h-[640px] flex flex-col">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-white/[0.05]">
            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
            <h2 className="text-sm font-semibold text-white">Live Activity</h2>
            <span className="ml-auto text-[10px] text-gray-600">{recentLogs.length} events</span>
          </div>
          {recentLogs.length === 0 ? (
            <p className="px-4 py-8 text-sm text-gray-600 text-center">No stream yet</p>
          ) : (
            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
              {recentLogs.map((log) => (
                <div key={log.id} className="px-4 py-3 hover:bg-white/[0.02] transition-colors">
                  <div className="flex items-start gap-2.5">
                    <LogTypeBadge type={log.type} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] text-gray-200 leading-snug break-words">{log.message}</p>
                      <p className="text-[10px] text-gray-600 mt-1">
                        {log.user?.username ?? "System"} | {formatRelative(log.createdAt)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({
  icon,
  iconClass,
  label,
  value,
  highlight,
  valueColor,
}: {
  icon: React.ReactNode;
  iconClass?: string;
  label: string;
  value: string | number;
  highlight?: boolean;
  valueColor?: string;
}) {
  return (
    <div className={`kpi-card ${highlight ? "border-amber-500/20 bg-amber-500/[0.03]" : ""}`}>
      <div className="flex items-center gap-2.5 mb-3">
        <div className={`flex items-center justify-center w-7 h-7 rounded-lg ${iconClass ?? "bg-primary/[0.10] border border-primary/25"}`}>
          {icon}
        </div>
        <span className="text-[10px] text-gray-500 font-semibold uppercase tracking-wider leading-tight">{label}</span>
      </div>
      <p className={`text-2xl font-bold tabular-nums ${valueColor ?? "text-white"}`}>{value}</p>
    </div>
  );
}

function AttentionCard({
  label,
  value,
  href,
  icon,
  tone,
}: {
  label: string;
  value: number;
  href: string;
  icon: React.ReactNode;
  tone: "neutral" | "amber" | "red" | "blue";
}) {
  const toneClass =
    tone === "amber"
      ? "border-amber-500/20 bg-amber-500/[0.06] text-amber-300"
      : tone === "red"
      ? "border-red-500/20 bg-red-500/[0.06] text-red-300"
      : tone === "blue"
      ? "border-blue-500/20 bg-blue-500/[0.06] text-blue-300"
      : "border-white/[0.07] bg-white/[0.02] text-gray-300";

  return (
    <Link href={href} className={`rounded-lg border p-3 transition-colors hover:bg-white/[0.03] ${toneClass}`}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-medium opacity-90">{label}</span>
        <span className="opacity-80">{icon}</span>
      </div>
      <div className="flex items-center justify-between">
        <p className="text-xl font-bold tabular-nums">{value}</p>
        <ArrowRight className="w-3.5 h-3.5 opacity-50" />
      </div>
    </Link>
  );
}

function QuickAction({
  href,
  title,
  description,
  icon,
}: {
  href: string;
  title: string;
  description: string;
  icon: React.ReactNode;
}) {
  return (
    <Link href={href} className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3 hover:bg-white/[0.04] transition-colors">
      <div className="flex items-center gap-2 mb-2">
        <div className="w-7 h-7 rounded-md bg-primary/[0.10] border border-primary/25 flex items-center justify-center">{icon}</div>
        <p className="text-[12px] font-semibold text-white">{title}</p>
      </div>
      <p className="text-[11px] text-gray-500 leading-relaxed">{description}</p>
    </Link>
  );
}

const LOG_TYPE_COLORS: Record<string, "success" | "danger" | "warning" | "muted" | "blue" | "purple" | "cyan"> = {
  AUTH_SUCCESS: "success",
  AUTH_FAIL: "danger",
  LICENSE_CREATED: "cyan",
  LICENSE_REVOKED: "danger",
  HWID_RESET: "warning",
  COMMAND_QUEUED: "blue",
  COMMAND_RESULT: "blue",
  DOWNLOAD: "purple",
  TOKEN_GENERATED: "purple",
  TOKEN_REVOKED: "warning",
};

function LogTypeBadge({ type }: { type: string }) {
  const variant = (LOG_TYPE_COLORS[type] ?? "muted") as never;
  return (
    <Badge variant={variant} className="text-[9px] mt-0.5 shrink-0 whitespace-nowrap px-1.5">
      {type.replace(/_/g, " ")}
    </Badge>
  );
}