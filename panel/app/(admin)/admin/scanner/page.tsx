import { Suspense } from "react";
import Link from "next/link";
import { Activity, Clock3, Search, ShieldCheck } from "lucide-react";
import { requireScannerAccess } from "@/lib/scanner-access";
import { db } from "@/lib/db";
import { ScanList } from "@/components/admin/ScanList";
import ScannerControls from "@/components/admin/ScannerControls";

export default async function ScannerPage({
  searchParams,
}: {
  searchParams: Promise<{ [k: string]: string | string[] | undefined }>;
}) {
  const { session, error } = await requireScannerAccess();
  if (error) return error as any;

  const sp = await searchParams;
  const preselect = typeof sp.licenseId === "string" ? sp.licenseId : "";

  // For admins show global; for users show own licenses' scans
  const where = session.role === "ADMIN" ? undefined : { license: { userId: session.userId } };
  const scans = await db.scan.findMany({
    orderBy: { startedAt: "desc" },
    take: 25,
    where,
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
    countsJson: (s.countsJson as any) ?? null,
  }));

  const licenses =
    session.role === "ADMIN"
      ? await db.license.findMany({
          select: {
            id: true,
            key: true,
            status: true,
            plan: true,
            user: { select: { username: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
      : await db.license.findMany({
          where: { userId: session.userId },
          select: {
            id: true,
            key: true,
            status: true,
            plan: true,
            user: { select: { username: true } },
          },
          orderBy: { createdAt: "desc" },
        });

  const latest = uiScans[0] ?? null;
  const latestCounts = (latest?.countsJson as Record<string, number> | null) ?? {};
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
            <p className="text-xs text-gray-500">Fleet scanner overview, run scans, and inspect findings</p>
          </div>
        </div>
        <div className="glass rounded-xl px-3 py-2 text-[11px] text-muted-foreground inline-flex items-center gap-2">
          <Clock3 className="w-3.5 h-3.5 text-primary" />
          Last update: {latest ? new Date(latest.startedAt).toLocaleString() : "-"}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <MetricCard
          label="Current Status"
          value={statusLabel}
          hint={latest ? `Latest scan: ${latest.type}` : "No scans queued yet"}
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
          label="Target Licenses"
          value={String(licenses.length)}
          hint={session.role === "ADMIN" ? "Global scope" : "Owned scope"}
          icon={<Activity className="w-4 h-4 text-primary" />}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,460px)_1fr] gap-6">
        <div className="space-y-4">
          <div className="glass rounded-xl p-4">
            <h2 className="text-sm font-medium mb-3 text-gray-200">Scan Actions</h2>
            <ScannerControls
              licenses={licenses}
              isAdmin={session.role === "ADMIN"}
              initialLicenseId={preselect}
              iconOnly
            />
          </div>
        </div>
        <div className="space-y-4">
          <div className="glass rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-medium text-gray-200">Recent Scans</h2>
              <Link href="/admin/scanner/all" className="text-xs text-primary hover:underline">
                View all
              </Link>
            </div>
            <Suspense fallback={<div>Loading...</div>}>
              <ScanList scans={uiScans as any} />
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