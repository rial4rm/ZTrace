import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { Activity, Terminal, Zap } from "lucide-react";
import { CommandPanel } from "./CommandPanel";

export const metadata = { title: "Commands - ZeroTrace" };

type LicenseRow = {
  id: string;
  key: string;
  plan: string;
  status: string;
  userId: string | null;
  user: { username: string } | null;
  hwidBinding: { licenseId: string } | null;
};

export default async function CommandsPage({
  searchParams,
}: {
  searchParams: Promise<{ license?: string }>;
}) {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") redirect("/login");

  const { license: preSelected } = await searchParams;

  const [licenses, pendingCommands, runningCommands] = await Promise.all([
    db.license.findMany({
      select: {
        id: true,
        key: true,
        plan: true,
        status: true,
        userId: true,
        user: { select: { username: true } },
        hwidBinding: { select: { licenseId: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.command.count({ where: { status: "PENDING" } }),
    db.command.count({ where: { status: "EXECUTING" } }),
  ]);

  const owned = licenses.filter((l: LicenseRow) => l.userId === session.user.id);
  const defaultLicenseId =
    preSelected ??
    owned.find((l: LicenseRow) => l.status === "ACTIVE" && !!l.hwidBinding)?.id ??
    owned.find((l: LicenseRow) => l.status === "ACTIVE")?.id ??
    owned[0]?.id ??
    licenses.find((l: LicenseRow) => l.status === "ACTIVE" && !!l.hwidBinding)?.id ??
    licenses.find((l: LicenseRow) => l.status === "ACTIVE")?.id ??
    licenses[0]?.id ??
    null;

  const activeLicenses = licenses.filter((l) => l.status === "ACTIVE").length;

  return (
    <div className="p-6 space-y-6 animate-fade-in-up">
      <section className="surface-hero p-5 md:p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="relative">
              <div className="absolute inset-0 bg-primary/20 rounded-xl blur-md" />
              <div className="relative flex items-center justify-center w-9 h-9 rounded-xl glass-green">
                <Terminal className="w-4 h-4 text-primary" />
              </div>
            </div>
            <div>
              <h1 className="text-xl font-bold text-white tracking-tight">Command Center</h1>
              <p className="text-xs text-gray-500">Dispatch cleaner operations and monitor execution in one place</p>
            </div>
          </div>
          <div className="glass rounded-xl px-3 py-2 text-[11px] text-muted-foreground inline-flex items-center gap-2">
            <Zap className="w-3.5 h-3.5 text-primary" />
            Live polling enabled
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <MetricCard label="Target Licenses" value={String(licenses.length)} hint="Selectable licenses" icon={<Activity className="w-4 h-4 text-primary" />} />
        <MetricCard label="Active Licenses" value={String(activeLicenses)} hint="Ready clients" icon={<Activity className="w-4 h-4 text-primary" />} />
        <MetricCard label="Queue State" value={`${runningCommands}/${pendingCommands}`} hint="running / pending" icon={<Terminal className="w-4 h-4 text-primary" />} />
      </div>

      <div className="surface-panel p-4 md:p-5">
        <CommandPanel licenses={licenses} initialLicenseId={defaultLicenseId} />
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