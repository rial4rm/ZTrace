import Link from "next/link";

type Scan = {
  id: string;
  licenseId: string;
  type: string;
  summary: string | null;
  countsJson: Record<string, number> | null;
  startedAt: string | Date;
  completedAt: string | Date | null;
};

export function ScanList({
  scans,
  detailBasePath = "/admin/scanner",
}: {
  scans: Scan[];
  detailBasePath?: string;
}) {
  if (!scans?.length) {
    return <div className="text-sm text-muted-foreground">No scans yet.</div>;
  }
  return (
    <div className="space-y-3 overflow-y-auto pr-1 max-h-[560px] rounded-lg">
      {scans.map((s) => {
        const c = s.countsJson || {};
        return (
          <Link
            key={s.id}
            href={`${detailBasePath}/${s.id}`}
            className="block rounded-lg p-3 transition-colors border border-white/10 bg-white/[0.02] hover:bg-white/[0.04]"
            prefetch={false}
          >
            <div className="flex items-center justify-between">
              <div className="font-medium tracking-tight inline-flex items-center gap-1.5">{s.type}{!s.completedAt && <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />}</div>
              <div className="text-[11px] text-muted-foreground">{new Date(s.startedAt).toLocaleString()}</div>
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground line-clamp-1">{s.summary || (!s.completedAt ? "Scan in progress..." : "-")}</div>
            <div className="mt-2 flex gap-2 text-xs">
              <Badge label="high" value={c["high"]} />
              <Badge label="medium" value={c["medium"]} />
              <Badge label="low" value={c["low"]} />
              <Badge label="info" value={c["info"]} />
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function Badge({ label, value }: { label: string; value?: number }) {
  if (!value) return null;
  const color =
    label === "high"
      ? "border-red-500/30 bg-red-500/15 text-red-400"
      : label === "medium"
      ? "border-yellow-500/30 bg-yellow-500/15 text-yellow-400"
      : label === "low"
      ? "border-blue-500/30 bg-blue-500/15 text-blue-400"
      : "border-white/10 bg-gray-500/15 text-gray-300";
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-medium ${color}`}>{label}:{value}</span>;
}