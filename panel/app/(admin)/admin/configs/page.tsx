import Link from "next/link";
import { db } from "@/lib/db";
import { FileJson, Globe2, Layers, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { auth } from "@/lib/auth";
import { NewConfigDialog } from "./NewConfigDialog";
import { ConfigActions } from "./ConfigActions";

interface SearchParams {
  view?: string;
}

export default async function ConfigsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await auth();
  if (!session?.user) return null;

  const sp = await searchParams;
  const view = sp.view === "shared" ? "shared" : "mine";
  const where = view === "shared" ? { isShared: true } : { createdBy: session.user.id };

  const configs = await db.configPayload.findMany({
    where,
    include: {
      creator: { select: { id: true, username: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  const sharedCount = configs.filter((c) => c.isShared).length;
  const privateCount = configs.length - sharedCount;

  return (
    <div className="animate-fade-in-up space-y-6 p-6">
      <section className="surface-hero p-5 md:p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="relative">
              <div className="absolute inset-0 bg-primary/20 rounded-xl blur-md" />
              <div className="relative flex items-center justify-center w-9 h-9 rounded-xl glass-green">
                <FileJson className="h-4 w-4 text-primary" />
              </div>
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">Configs</h1>
              <p className="text-xs text-gray-500">Reusable JSON payloads for runtime presets and action bundles</p>
            </div>
          </div>
          <NewConfigDialog />
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <MetricCard label="Current View" value={view === "shared" ? "Shared" : "Mine"} hint="Toggle below" icon={<Layers className="w-4 h-4 text-primary" />} />
        <MetricCard label="Total" value={String(configs.length)} hint="Loaded configs" icon={<FileJson className="w-4 h-4 text-primary" />} />
        <MetricCard label="Shared" value={String(sharedCount)} hint="Globally visible" icon={<Globe2 className="w-4 h-4 text-primary" />} />
        <MetricCard label="Private" value={String(privateCount)} hint="Owner-only configs" icon={<UserRound className="w-4 h-4 text-primary" />} />
      </div>

      <div className="flex items-center gap-2">
        <Link
          href="/admin/configs?view=mine"
          className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
            view === "mine" ? "border-primary/40 bg-primary/10 text-primary" : "border-white/10 text-gray-400 hover:text-gray-200"
          }`}
        >
          My Configs
        </Link>
        <Link
          href="/admin/configs?view=shared"
          className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
            view === "shared" ? "border-primary/40 bg-primary/10 text-primary" : "border-white/10 text-gray-400 hover:text-gray-200"
          }`}
        >
          Shared
        </Link>
      </div>

      <div className="surface-table overflow-hidden rounded-xl">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-white/[0.05]">
                {["Name", "Owner", "Visibility", "Updated", "Payload Preview", ""].map((h) => (
                  <th key={h} className="whitespace-nowrap px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-wider text-gray-600">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {configs.map((cfg) => (
                <tr key={cfg.id} className="group border-b border-white/[0.03] transition-colors hover:bg-white/[0.02]">
                  <td className="px-4 py-3">
                    <p className="text-[13px] font-semibold text-gray-200">{cfg.name}</p>
                    {cfg.description && <p className="mt-0.5 text-[11px] text-gray-500">{cfg.description}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-400">
                    <span className="inline-flex items-center gap-1.5">
                      <UserRound className="h-3 w-3" />
                      {cfg.creator.username}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {cfg.isShared ? (
                      <Badge variant="blue">
                        <Globe2 className="mr-1 h-3 w-3" />Shared
                      </Badge>
                    ) : (
                      <Badge variant="muted">Private</Badge>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">{formatDate(cfg.updatedAt)}</td>
                  <td className="px-4 py-3">
                    <code className="inline-block max-w-[420px] truncate rounded bg-black/30 px-2 py-1 font-mono text-[11px] text-gray-400">
                      {JSON.stringify(cfg.payload)}
                    </code>
                  </td>
                  <td className="px-4 py-3">
                    <ConfigActions
                      config={{
                        id: cfg.id,
                        isShared: cfg.isShared,
                        isOwner: cfg.createdBy === session.user.id,
                        name: cfg.name,
                        description: cfg.description,
                        ownerName: cfg.creator.username,
                        updatedAt: formatDate(cfg.updatedAt),
                        payload: cfg.payload,
                      }}
                    />
                  </td>
                </tr>
              ))}
              {configs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center text-sm text-gray-600">
                    No configs found for this view
                  </td>
                </tr>
              )}
            </tbody>
          </table>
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