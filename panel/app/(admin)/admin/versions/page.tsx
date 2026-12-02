import { db } from "@/lib/db";
import { Activity, Download, PackageCheck, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { UploadVersionForm } from "./UploadVersionForm";
import { SetCurrentButton } from "./SetCurrentButton";

export default async function VersionsPage() {
  const versions = await db.version.findMany({
    include: { _count: { select: { downloads: true } } },
    orderBy: { uploadedAt: "desc" },
  });

  const current = versions.find((v) => v.isCurrent) ?? null;
  const totalDownloads = versions.reduce((acc, v) => acc + v._count.downloads, 0);

  return (
    <div className="p-6 space-y-6 animate-fade-in-up">
      <section className="surface-hero p-5 md:p-6">
        <div className="flex items-start gap-3">
          <div className="relative">
            <div className="absolute inset-0 bg-primary/20 rounded-xl blur-md" />
            <div className="relative flex items-center justify-center w-9 h-9 rounded-xl glass-green">
              <Download className="w-4 h-4 text-primary" />
            </div>
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">Client Versions</h1>
            <p className="text-xs text-gray-500">Manage build uploads and release the active client package</p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <MetricCard label="Total Versions" value={String(versions.length)} hint="Uploaded builds" icon={<PackageCheck className="w-4 h-4 text-primary" />} />
        <MetricCard label="Current" value={current?.version ?? "-"} hint="Live client version" icon={<ShieldCheck className="w-4 h-4 text-primary" />} />
        <MetricCard label="Total Downloads" value={String(totalDownloads)} hint="Across all versions" icon={<Activity className="w-4 h-4 text-primary" />} />
        <MetricCard label="Archived" value={String(Math.max(versions.length - (current ? 1 : 0), 0))} hint="Non-current builds" icon={<Download className="w-4 h-4 text-primary" />} />
      </div>

      <UploadVersionForm />

      <div className="surface-table overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b border-white/[0.05]">
              {["Version", "Status", "Downloads", "Hash (SHA-256)", "Uploaded", ""].map((h) => (
                <th key={h} className="text-left px-4 py-3 text-[10px] font-semibold text-gray-600 uppercase tracking-wider">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id} className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors">
                <td className="px-4 py-3 font-mono text-sm text-gray-200 font-semibold">{v.version}</td>
                <td className="px-4 py-3">{v.isCurrent ? <Badge variant="success">Current</Badge> : <Badge variant="muted">Archived</Badge>}</td>
                <td className="px-4 py-3 text-xs text-gray-500 tabular-nums">{v._count.downloads}</td>
                <td className="px-4 py-3 font-mono text-[11px] text-gray-600 truncate max-w-[180px]" title={v.fileHash}>
                  {v.fileHash.slice(0, 16)}...
                </td>
                <td className="px-4 py-3 text-xs text-gray-500">{formatDate(v.uploadedAt)}</td>
                <td className="px-4 py-3">{!v.isCurrent && <SetCurrentButton versionId={v.id} version={v.version} />}</td>
              </tr>
            ))}
            {versions.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-sm text-gray-600">
                  No versions uploaded yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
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
    <div className="kpi-card">
      <div className="flex items-center justify-between mb-2">
        <p className="text-[11px] uppercase tracking-wider text-gray-500">{label}</p>
        {icon}
      </div>
      <p className="text-lg font-semibold text-white">{value}</p>
      <p className="text-[11px] text-muted-foreground mt-1">{hint}</p>
    </div>
  );
}