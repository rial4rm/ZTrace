import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { FileJson, Globe2, UserRound, Info, Rocket, ShieldCheck, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { NewConfigDialog } from "@/app/(admin)/admin/configs/NewConfigDialog";
import { ConfigActions } from "@/app/(admin)/admin/configs/ConfigActions";
import { ConfigFilters } from "./ConfigFilters";

interface SearchParams {
  view?: string;
  q?: string;
  ran?: string;
}

type ConfigRow = {
  id: string;
  name: string;
  description: string | null;
  payload: unknown;
  isShared: boolean;
  updatedAt: Date;
  createdBy: string;
  creator: { id: string; username: string };
};

export default async function DashboardConfigsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const isAdmin = session.user.role === "ADMIN";
  const hasLifetimePlus = !!(await db.license.findFirst({
    where: {
      userId: session.user.id,
      status: "ACTIVE",
      plan: "LIFETIME_PLUS" as never,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    select: { id: true },
  }));

  if (!isAdmin && !hasLifetimePlus) {
    return (
      <div className="animate-fade-in-up space-y-5 p-6">
        <section className="surface-hero p-5">
          <h1 className="text-xl font-bold tracking-tight text-white">Configs</h1>
          <p className="text-xs text-gray-500">This feature is available to Lifetime Plus users.</p>
        </section>
        <div className="surface-panel p-5 text-sm text-gray-400">
          Upgrade to <span className="text-primary font-medium">Lifetime Plus</span> to create and share config payloads with the community.
        </div>
      </div>
    );
  }

  const sp = await searchParams;
  const view = sp.view === "shared" ? "shared" : "mine";
  const q = sp.q?.trim() ?? "";
  const ran = sp.ran === "yes" ? "yes" : sp.ran === "no" ? "no" : "";
  const where = {
    ...(view === "shared" ? { isShared: true } : { createdBy: session.user.id }),
    ...(q
      ? {
          OR: [
            { name: { contains: q } },
            { description: { contains: q } },
            { creator: { username: { contains: q } } },
          ],
        }
      : {}),
  };

  const configModel = (db as unknown as {
    configPayload: { findMany: (args: object) => Promise<ConfigRow[]> };
  }).configPayload;
  const configs = await configModel.findMany({
    where,
    include: {
      creator: { select: { id: true, username: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  const configIds = configs.map((c: ConfigRow) => c.id);
  const lastExecRows =
    configIds.length === 0
      ? []
      : await db.$queryRaw<Array<{ configId: string; lastQueuedAt: Date }>>(Prisma.sql`
          SELECT
            JSON_UNQUOTE(JSON_EXTRACT(payload, '$.configId')) AS configId,
            MAX(queued_at) AS lastQueuedAt
          FROM commands
          WHERE queued_by = ${session.user.id}
            AND JSON_UNQUOTE(JSON_EXTRACT(payload, '$.configId')) IN (${Prisma.join(configIds)})
          GROUP BY JSON_UNQUOTE(JSON_EXTRACT(payload, '$.configId'))
        `);
  const lastExecMap = new Map(lastExecRows.map((row) => [row.configId, row.lastQueuedAt]));
  const filteredConfigs = configs.filter((cfg: ConfigRow) => {
    const hasRun = !!lastExecMap.get(cfg.id);
    if (ran === "yes") return hasRun;
    if (ran === "no") return !hasRun;
    return true;
  });
  const myHref = `/dashboard/configs?view=mine${q ? `&q=${encodeURIComponent(q)}` : ""}${ran ? `&ran=${ran}` : ""}`;
  const sharedHref = `/dashboard/configs?view=shared${q ? `&q=${encodeURIComponent(q)}` : ""}${ran ? `&ran=${ran}` : ""}`;

  return (
    <div className="animate-fade-in-up space-y-6 p-6">
      <section className="surface-hero p-5 md:p-6">
        <div className="relative z-10 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[10px] text-primary mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              Reusable Automation
            </div>
            <div className="mb-0.5 flex items-center gap-2">
              <FileJson className="h-4 w-4 text-primary" />
              <h1 className="text-2xl font-bold tracking-tight text-white">Configs</h1>
            </div>
            <p className="text-xs text-gray-400">Create payloads once, run any time, and share with Lifetime Plus users.</p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/dashboard" className="btn-surface h-9 px-3 text-xs">Back to Dashboard</Link>
            <NewConfigDialog />
          </div>
        </div>
      </section>

      <div className="surface-panel border-primary/20 bg-primary/[0.06]">
        <div className="mb-2 flex items-center gap-2">
          <Info className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold text-white">What Configs Are Used For</h2>
        </div>
        <p className="text-xs leading-relaxed text-gray-300">
          Configs are reusable command runbooks for Lifetime Plus. Build once, save, share, and run the same action order any time without rebuilding commands manually.
        </p>
        <div className="mt-3 grid gap-2 md:grid-cols-3">
          <div className="rounded-lg border border-white/10 bg-black/20 p-2.5">
            <p className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-gray-200">
              <Rocket className="h-3.5 w-3.5 text-primary" />
              How to use
            </p>
            <p className="text-[11px] text-gray-400">Create payload → choose commands + order → save → run from card buttons.</p>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/20 p-2.5">
            <p className="mb-1 text-[11px] font-medium text-gray-200">Sharing</p>
            <p className="text-[11px] text-gray-400">Set a config to Shared so other Lifetime Plus users can view and run it.</p>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/20 p-2.5">
            <p className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-gray-200">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              Execution note
            </p>
            <p className="text-[11px] text-gray-400">Runs queue commands to your active license only. Client must be online to execute.</p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <a
          href={myHref}
          className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
            view === "mine" ? "border-primary/40 bg-primary/10 text-primary" : "border-white/10 text-gray-400 hover:text-gray-200"
          }`}
        >
          My Configs
        </a>
        <a
          href={sharedHref}
          className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
            view === "shared" ? "border-primary/40 bg-primary/10 text-primary" : "border-white/10 text-gray-400 hover:text-gray-200"
          }`}
        >
          Shared
        </a>
      </div>

      <div className="surface-panel">
        <ConfigFilters />
      </div>

      {filteredConfigs.length === 0 ? (
        <div className="surface-card px-4 py-16 text-center text-sm text-gray-600">
          No configs found for this view
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredConfigs.map((cfg: ConfigRow) => (
            <div key={cfg.id} className="surface-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold text-gray-200">{cfg.name}</p>
                  {cfg.description && <p className="mt-0.5 line-clamp-2 text-[11px] text-gray-500">{cfg.description}</p>}
                </div>
                {cfg.isShared ? <Badge variant="blue"><Globe2 className="mr-1 h-3 w-3" />Shared</Badge> : <Badge variant="muted">Private</Badge>}
              </div>

              <div className="text-xs text-gray-500 space-y-1">
                <div className="inline-flex items-center gap-1.5">
                  <UserRound className="h-3 w-3" />
                  {cfg.creator.username}
                </div>
                <p>Updated: {formatDate(cfg.updatedAt)}</p>
                <p>Last executed: {lastExecMap.get(cfg.id) ? formatDate(lastExecMap.get(cfg.id) as Date) : "Never"}</p>
              </div>

              <code className="block truncate rounded bg-black/30 px-2 py-1 text-[11px] text-gray-400">
                {JSON.stringify(cfg.payload)}
              </code>

              <ConfigActions
                mode="card"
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
