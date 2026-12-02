import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Activity, Clock3, Search, ShieldCheck } from "lucide-react";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ScanList } from "@/components/admin/ScanList";
import ScannerControls from "@/components/admin/ScannerControls";

export default async function UserScannerPage({
  searchParams,
}: {
  searchParams: Promise<{ [k: string]: string | string[] | undefined }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const sp = await searchParams;
  const preselect = typeof sp.licenseId === "string" ? sp.licenseId : "";

  const licenses = await db.license.findMany({
    where: { userId: session.user.id },
    select: {
      id: true,
      key: true,
      status: true,
      plan: true,
      user: { select: { username: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  if (licenses.length === 0) {
    return (
      <div className="p-6 space-y-3">
        <h1 className="text-xl font-bold text-white tracking-tight">Scanner</h1>
        <p className="text-sm text-muted-foreground">
          You need an active license before scanner access is available.
        </p>
      </div>
    );
  }

  const scans = await db.scan.findMany({
    where: { license: { userId: session.user.id } },
    orderBy: { startedAt: "desc" },
    take: 25,
    select: {
      id: true,
      licenseId: true,
      type: true,
      summary: true,
      countsJson: true,
      startedAt: true,
      completedAt: true,
    },
  });
  const uiScans = scans.map((s) => ({
    ...s,
    countsJson: (s.countsJson as Record<string, number> | null) ?? null,
  }));
  const latest = uiScans[0] ?? null;
  const latestCounts = latest?.countsJson ?? {};
  const latestSignals =
    Number(latestCounts.high ?? 0) +
    Number(latestCounts.medium ?? 0) +
    Number(latestCounts.low ?? 0) +
    Number(latestCounts.info ?? 0);
  const statusLabel = !latest
    ? "No scans yet"
    : Number(latestCounts.high ?? 0) > 0
    ? "Detected"
    : Number(latestCounts.medium ?? 0) > 0
    ? "Warnings"
    : "Clean";

  return (
    <div className="p-6 space-y-6 animate-fade-in-up">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <div className="relative">
            <div className="absolute inset-0 bg-primary/20 rounded-xl blur-md" />
            <div className="relative flex items-center justify-center w-9 h-9 rounded-xl glass-green">
              <Search className="w-4 h-4 text-primary" />
            </div>
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">Scanner</h1>
            <p className="text-xs text-gray-500">Run scans, track risk, and inspect artifacts for your own machine</p>
          </div>
        </div>
        <div className="glass rounded-xl px-3 py-2 text-[11px] text-muted-foreground inline-flex items-center gap-2">
          <Clock3 className="w-3.5 h-3.5 text-primary" />
          Last update: {latest ? new Date(latest.startedAt).toLocaleString() : "—"}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <MetricCard
          label="Current Status"
          value={statusLabel}
          hint={latest ? `Latest scan: ${latest.type}` : "Run your first scan"}
          icon={<ShieldCheck className="w-4 h-4 text-primary" />}
        />
        <MetricCard
          label="Recent Scans"
          value={String(uiScans.length)}
          hint="Last 25 results"
          icon={<Activity className="w-4 h-4 text-primary" />}
        />
        <MetricCard
          label="Signals (Latest)"
          value={String(latestSignals)}
          hint="high + medium + low + info"
          icon={<Search className="w-4 h-4 text-primary" />}
        />
        <MetricCard
          label="High Severity"
          value={String(Number(latestCounts.high ?? 0))}
          hint="from latest scan"
          icon={<Activity className="w-4 h-4 text-primary" />}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,440px)_1fr] gap-6">
        <div className="space-y-4">
          <div className="glass rounded-xl p-4">
            <h2 className="text-sm font-medium mb-3 text-gray-200">Scan Actions</h2>
            <ScannerControls licenses={licenses} isAdmin={false} initialLicenseId={preselect} />
          </div>
        </div>
        <div className="space-y-4">
          <div className="glass rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-medium text-gray-200">Recent Scans</h2>
              <Link href="/dashboard/scanner" className="text-[11px] text-primary hover:underline">
                Refresh
              </Link>
            </div>
            <Suspense fallback={<div>Loading…</div>}>
              <ScanList scans={uiScans} detailBasePath="/dashboard/scanner" />
            </Suspense>
          </div>
        </div>
      </div>
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="glass rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <p className="text-[11px] uppercase tracking-wider text-gray-500">{label}</p>
        {icon}
      </div>
      <p className="text-lg font-semibold text-white">{value}</p>
      <p className="text-[11px] text-muted-foreground mt-1">{hint}</p>
    </div>
  );
}
