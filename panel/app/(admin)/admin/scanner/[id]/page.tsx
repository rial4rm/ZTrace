import Link from "next/link";
import { AlertTriangle, CheckCircle2, CircleDot, ShieldAlert, ShieldCheck } from "lucide-react";
import { requireScannerAccess } from "@/lib/scanner-access";
import { db } from "@/lib/db";
import { ScanDetailFilters } from "@/components/admin/ScanDetailFilters";

type SearchParams = { [k: string]: string | string[] | undefined };

type FindingWhere = {
  scanId: string;
  artifactType?: string;
  severity?: string;
  artifact?: { contains: string };
};

export default async function ScanDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { error } = await requireScannerAccess();
  if (error) return error as any;

  const { id } = await params;
  const scanId = decodeURIComponent(String(id || "")).trim();
  const sp = await searchParams;
  const getParam = (key: string) => {
    const raw = sp[key];
    return typeof raw === "string" ? raw.trim() : "";
  };
  const type = getParam("type").toLowerCase();
  const severity = getParam("severity").toLowerCase();
  const q = getParam("q");
  const page = Math.max(parseInt(getParam("page") || "1"), 1);
  const pageSize = Math.min(Math.max(parseInt(getParam("pageSize") || "50"), 1), 200);
  const skip = (page - 1) * pageSize;

  const scan = await db.scan.findFirst({
    where: { id: scanId },
    select: {
      id: true,
      licenseId: true,
      type: true,
      summary: true,
      countsJson: true,
      startedAt: true,
      completedAt: true,
      license: { select: { key: true } },
    },
  });

  if (!scan) return <div className="p-6">Scan not found.</div>;

  const where: FindingWhere = { scanId };
  if (type) where.artifactType = type;
  if (severity) where.severity = severity;
  if (q) where.artifact = { contains: q };

  const [total, totalAll, findings, cHigh, cMed, cLow, cInfo, highCritCount, memoryHits] = await Promise.all([
    db.finding.count({ where }),
    db.finding.count({ where: { scanId: scan.id } }),
    db.finding.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
      select: {
        id: true,
        artifactType: true,
        artifact: true,
        group: true,
        severity: true,
        score: true,
        createdAt: true,
      },
    }),
    db.finding.count({ where: { scanId: scan.id, severity: "high" } }),
    db.finding.count({ where: { scanId: scan.id, severity: "medium" } }),
    db.finding.count({ where: { scanId: scan.id, severity: "low" } }),
    db.finding.count({ where: { scanId: scan.id, severity: "info" } }),
    db.finding.count({ where: { scanId: scan.id, severity: { in: ["high", "critical"] } } }),
    db.finding.count({ where: { scanId: scan.id, artifactType: "memory" } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const buildPageHref = (nextPage: number) => {
    const params = new URLSearchParams();
    if (type) params.set("type", type);
    if (severity) params.set("severity", severity);
    if (q) params.set("q", q);
    if (pageSize !== 50) params.set("pageSize", String(pageSize));
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    return qs ? `?${qs}` : "?";
  };

  const detected = highCritCount >= 3 || (highCritCount >= 1 && memoryHits >= 2);
  const warnings = !detected && (cMed >= 5 || (cMed >= 1 && cHigh + cMed >= 3));
  const status = detected ? "Detected" : warnings ? "Warnings" : "Clean";

  const bannerClass = detected
    ? "border-red-500/30 bg-red-500/10"
    : warnings
    ? "border-yellow-500/30 bg-yellow-500/10"
    : "border-emerald-500/30 bg-emerald-500/10";

  return (
    <div className="p-6 space-y-6 animate-fade-in-up">
      <section className="surface-hero p-5 md:p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Scanner Result</h1>
            <p className="text-sm text-gray-400">Artifact-level evidence and severity scoring for this run.</p>
          </div>
          <Link href="/admin/scanner" className="text-xs text-primary hover:underline">
            Back to Scanner
          </Link>
        </div>
      </section>

      <div className={`rounded-xl border p-4 ${bannerClass}`}>
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-black/30 flex items-center justify-center">
              {status === "Detected" ? (
                <ShieldAlert className="w-4 h-4 text-red-300" />
              ) : status === "Warnings" ? (
                <AlertTriangle className="w-4 h-4 text-yellow-300" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-300" />
              )}
            </div>
            <div>
              <div className="text-sm font-semibold">{status}</div>
              <div className="text-[11px] text-white/70">{scan.summary || "Results below"}</div>
            </div>
          </div>
          <div className="text-[11px] text-white/60">
            Started {new Date(scan.startedAt).toLocaleString()} | Completed {new Date(scan.completedAt).toLocaleString()}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        <StatCard label="High" value={cHigh} tone="high" />
        <StatCard label="Medium" value={cMed} tone="medium" />
        <StatCard label="Low" value={cLow} tone="low" />
        <StatCard label="Info" value={cInfo} tone="info" />
        <StatCard label="Total Findings" value={totalAll} tone="neutral" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-5">
        <div className="surface-panel">
          <h3 className="text-sm font-semibold mb-2">Indication Log</h3>
          <div className="mb-3">
            <ScanDetailFilters />
          </div>
          <div className="rounded-lg overflow-hidden border border-white/5 h-[520px]">
            <div className="overflow-x-auto overflow-y-auto h-full">
              <table className="min-w-[900px] w-full text-sm">
                <thead className="sticky top-0 bg-black/40 backdrop-blur">
                  <tr className="border-b border-white/10">
                    <th className="text-left px-3 py-2">Type</th>
                    <th className="text-left px-3 py-2 w-[50%]">Artifact</th>
                    <th className="text-left px-3 py-2 w-[20%]">Group</th>
                    <th className="text-left px-3 py-2">Severity</th>
                    <th className="text-left px-3 py-2">Score</th>
                    <th className="text-left px-3 py-2">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {findings.map((f) => (
                    <tr
                      key={f.id}
                      className={`border-b border-white/5 hover:bg-white/5 ${
                        f.severity === "high" || f.severity === "critical"
                          ? "bg-red-500/[0.04]"
                          : f.severity === "medium"
                          ? "bg-yellow-500/[0.04]"
                          : ""
                      }`}
                    >
                      <td className="px-3 py-2">{f.artifactType}</td>
                      <td className="px-3 py-2 break-words">{f.artifact}</td>
                      <td className="px-3 py-2 text-xs text-muted-foreground break-words">{f.group}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`px-2 py-0.5 rounded text-xs ${
                            f.severity === "high" || f.severity === "critical"
                              ? "bg-red-500/20 text-red-400"
                              : f.severity === "medium"
                              ? "bg-yellow-500/20 text-yellow-400"
                              : "bg-gray-500/20 text-gray-300"
                          }`}
                        >
                          {f.severity}
                        </span>
                      </td>
                      <td className="px-3 py-2">{f.score}</td>
                      <td className="px-3 py-2 text-xs">{new Date(f.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                  {findings.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-sm text-muted-foreground">
                        No findings
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground border-t border-white/5">
              <div>
                Showing {findings.length} of {total} filtered result(s)
              </div>
              <div className="flex items-center gap-2">
                <span>Page {page} / {totalPages}</span>
                {page > 1 ? (
                  <Link href={buildPageHref(page - 1)} className="px-2 py-1 rounded border border-white/10 hover:bg-white/5 text-[11px]">
                    Prev
                  </Link>
                ) : (
                  <span className="px-2 py-1 rounded border border-white/10 opacity-50 text-[11px]">Prev</span>
                )}
                {page < totalPages ? (
                  <Link href={buildPageHref(page + 1)} className="px-2 py-1 rounded border border-white/10 hover:bg-white/5 text-[11px]">
                    Next
                  </Link>
                ) : (
                  <span className="px-2 py-1 rounded border border-white/10 opacity-50 text-[11px]">Next</span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="surface-panel space-y-3 h-fit">
          <h3 className="text-sm font-semibold">Scan Summary</h3>
          <SummaryRow label="Type" value={scan.type} />
          <SummaryRow label="License" value={scan.license.key} />
          <SummaryRow label="License ID" value={scan.licenseId} mono />
          <SummaryRow label="Scan ID" value={scan.id} mono />
          <SummaryRow label="Memory Hits" value={memoryHits} />
          <SummaryRow label="High/Critical" value={highCritCount} />
          <div className="pt-2 border-t border-white/10 text-[11px] text-muted-foreground">
            Status uses high/critical findings and memory evidence weighting.
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "high" | "medium" | "low" | "info" | "neutral";
}) {
  const styles =
    tone === "high"
      ? "text-red-400"
      : tone === "medium"
      ? "text-yellow-400"
      : tone === "low"
      ? "text-blue-400"
      : tone === "info"
      ? "text-gray-300"
      : "text-white";
  const Icon = tone === "high" ? ShieldAlert : tone === "medium" ? AlertTriangle : tone === "neutral" ? CircleDot : CheckCircle2;

  return (
    <div className="kpi-card">
      <div className="flex items-center justify-between">
        <p className="text-[11px] uppercase tracking-wider text-gray-500">{label}</p>
        <Icon className="w-3.5 h-3.5 text-gray-500" />
      </div>
      <p className={`text-lg font-semibold mt-1 ${styles}`}>{value}</p>
    </div>
  );
}

function SummaryRow({ label, value, mono }: { label: string; value: string | number; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs border-b border-white/5 pb-2">
      <div className="flex items-center gap-2 text-gray-400">
        <CircleDot className="w-3.5 h-3.5 text-gray-400" />
        <span>{label}</span>
      </div>
      <span className={`text-gray-200 text-right ${mono ? "font-mono" : ""}`}>{value}</span>
    </div>
  );
}