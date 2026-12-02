import Link from "next/link";
import { ListFilter, Search, History } from "lucide-react";
import { requireScannerAccess } from "@/lib/scanner-access";
import { db } from "@/lib/db";
import { AllScansFilters } from "@/components/admin/AllScansFilters";

export default async function AllScansPage({ searchParams }: { searchParams?: Record<string, string> }) {
  const { session, error } = await requireScannerAccess();
  if (error) return error as any;
  const sp = searchParams || {};
  const q = sp["q"] || "";
  const page = Math.max(parseInt(sp["page"] || "1"), 1);
  const pageSize = Math.min(Math.max(parseInt(sp["pageSize"] || "50"), 1), 200);
  const skip = (page - 1) * pageSize;

  const where: any = session.role === "ADMIN" ? {} : { license: { userId: session.userId } };
  if (q)
    where.OR = [
      { type: { contains: q } },
      { summary: { contains: q } },
    ];

  const [total, scans] = await Promise.all([
    db.scan.count({ where }),
    db.scan.findMany({
      where,
      orderBy: { startedAt: "desc" },
      skip,
      take: pageSize,
      select: { id: true, licenseId: true, type: true, summary: true, countsJson: true, startedAt: true },
    }),
  ]);

  return (
    <div className="p-6 space-y-5 animate-fade-in-up">
      <section className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-primary/12 via-primary/5 to-transparent p-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11px] text-primary mb-2">
              <History className="w-3.5 h-3.5" />
              Scan History
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">All Scans</h1>
            <p className="text-sm text-gray-400">Browse historical scanner runs, filter artifacts, and open detailed results.</p>
          </div>
          <Link href="/admin/scanner" className="text-xs text-primary hover:underline">
            Back to Scanner
          </Link>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard label="Total Results" value={String(total)} icon={<Search className="w-3.5 h-3.5 text-gray-500" />} />
        <StatCard label="Current Page" value={String(page)} icon={<ListFilter className="w-3.5 h-3.5 text-gray-500" />} />
        <StatCard label="Page Size" value={String(pageSize)} icon={<ListFilter className="w-3.5 h-3.5 text-gray-500" />} />
      </div>

      <div className="glass rounded-xl p-3 overflow-x-auto border border-white/[0.08]">
        <AllScansFilters />
      </div>

      <div className="glass rounded-xl overflow-hidden border border-white/[0.08]">
        <div className="overflow-x-auto overflow-y-auto max-h-[560px]">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-black/35 backdrop-blur">
              <tr className="border-b border-white/10">
                <th className="text-left px-3 py-2">Type</th>
                <th className="text-left px-3 py-2">Summary</th>
                <th className="text-left px-3 py-2">Time</th>
                <th className="text-left px-3 py-2">Open</th>
              </tr>
            </thead>
            <tbody>
              {scans.map((s) => (
                <tr key={s.id} className="border-b border-white/5 hover:bg-white/5">
                  <td className="px-3 py-2">{s.type}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{s.summary || "—"}</td>
                  <td className="px-3 py-2 text-xs">{new Date(s.startedAt).toLocaleString()}</td>
                  <td className="px-3 py-2">
                    <Link className="text-primary text-xs hover:underline" href={`/admin/scanner/${s.id}`}>
                      View
                    </Link>
                  </td>
                </tr>
              ))}
              {scans.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-10 text-center text-sm text-muted-foreground">
                    No scan results for this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground border-t border-white/5">
          <div>{total} results</div>
          <div>Page {page}</div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="glass rounded-xl p-3 border border-white/[0.08]">
      <div className="flex items-center justify-between">
        <p className="text-[11px] uppercase tracking-wider text-gray-500">{label}</p>
        {icon}
      </div>
      <p className="text-lg font-semibold text-white mt-1">{value}</p>
    </div>
  );
}
