import { db } from "@/lib/db";
import { Key, ShieldCheck, Ticket, UserCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { LicenseActions } from "./LicenseActions";
import { GenerateLicenseDialog } from "./GenerateLicenseDialog";
import { TableControls } from "@/components/admin/TableControls";
import { Suspense } from "react";

type LicenseRow = {
  id: string;
  key: string;
  status: "ACTIVE" | "EXPIRED" | "REVOKED";
  plan: "PREMIUM" | "LIFETIME_PLUS";
  userId: string | null;
  user: { username: string; discordId: string } | null;
  hwidLocked: boolean;
  hwidBinding: { lastSeenAt: Date } | null;
  expiresAt: Date | null;
  createdAt: Date;
};

interface SearchParams {
  page?: string;
  q?: string;
  status?: string;
  plan?: string;
}

export default async function LicensesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page ?? "1"));
  const limit = 25;
  const search = sp.q?.trim() ?? "";
  const status = sp.status as "ACTIVE" | "EXPIRED" | "REVOKED" | "UNREDEEMED" | undefined;
  const plan = sp.plan as "PREMIUM" | "LIFETIME_PLUS" | undefined;

  const statusWhere =
    status === "UNREDEEMED"
      ? { status: "ACTIVE" as const, userId: null }
      : status
      ? { status }
      : {};

  const where = {
    ...statusWhere,
    ...(plan ? { plan } : {}),
    ...(search
      ? {
          OR: [{ key: { contains: search } }, { user: { username: { contains: search } } }],
        }
      : {}),
  };

  const [licenses, total] = await Promise.all([
    db.license.findMany({
      where,
      include: {
        user: { select: { username: true, discordId: true } },
        hwidBinding: { select: { lastSeenAt: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.license.count({ where }),
  ]);

  const totalPages = Math.ceil(total / limit);
  const activeCount = licenses.filter((l) => l.status === "ACTIVE").length;
  const redeemedCount = licenses.filter((l) => !!l.userId).length;
  const hwidBoundCount = licenses.filter((l) => !!l.hwidBinding).length;

  return (
    <div className="p-6 space-y-6 animate-fade-in-up">
      <section className="surface-hero p-5 md:p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="relative">
              <div className="absolute inset-0 bg-primary/20 rounded-xl blur-md" />
              <div className="relative flex items-center justify-center w-9 h-9 rounded-xl glass-green">
                <Key className="w-4 h-4 text-primary" />
              </div>
            </div>
            <div>
              <h1 className="text-xl font-bold text-white tracking-tight">Licenses</h1>
              <p className="text-xs text-gray-500">Manage key lifecycle, assignment, and hardware binding state</p>
            </div>
          </div>
          <GenerateLicenseDialog />
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <MetricCard label="Total (Filtered)" value={String(total)} hint="Current query scope" icon={<Ticket className="w-4 h-4 text-primary" />} />
        <MetricCard label="Active" value={String(activeCount)} hint="On current page" icon={<ShieldCheck className="w-4 h-4 text-primary" />} />
        <MetricCard label="Redeemed" value={String(redeemedCount)} hint="Assigned to users" icon={<UserCheck className="w-4 h-4 text-primary" />} />
        <MetricCard label="HWID Bound" value={String(hwidBoundCount)} hint="Locked devices" icon={<ShieldCheck className="w-4 h-4 text-primary" />} />
      </div>

      <Suspense fallback={<div className="h-10 surface-card animate-pulse" />}>
        <TableControls
          searchParam="q"
          searchPlaceholder="Search key or username..."
          filters={[
            {
              param: "status",
              label: "Status",
              options: [
                { value: "ACTIVE", label: "Active" },
                { value: "UNREDEEMED", label: "Unredeemed" },
                { value: "EXPIRED", label: "Expired" },
                { value: "REVOKED", label: "Revoked" },
              ],
            },
            {
              param: "plan",
              label: "Plan",
              options: [
                { value: "PREMIUM", label: "Premium" },
                { value: "LIFETIME_PLUS", label: "Lifetime Plus" },
              ],
            },
          ]}
          total={total}
          page={page}
          limit={limit}
          totalPages={totalPages}
        />
      </Suspense>

      <div className="surface-table">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-white/[0.05]">
                {["Key", "Status", "Plan", "User", "HWID", "Expires", "Created", ""].map((h) => (
                  <th key={h} className="text-left px-4 py-3 text-[10px] font-semibold text-gray-600 uppercase tracking-wider whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {licenses.map((license: LicenseRow) => (
                <tr key={license.id} className="border-b border-white/[0.03] hover:bg-white/[0.02] transition-colors group">
                  <td className="px-4 py-3 font-mono text-xs text-gray-300">{license.key}</td>
                  <td className="px-4 py-3"><StatusBadge status={license.status} isRedeemed={!!license.userId} /></td>
                  <td className="px-4 py-3"><PlanBadge plan={license.plan} /></td>
                  <td className="px-4 py-3 text-xs text-gray-400">
                    {license.user?.username ?? <span className="italic opacity-40">Unassigned</span>}
                  </td>
                  <td className="px-4 py-3">
                    {!license.hwidLocked ? (
                      <span className="text-[11px] text-gray-600">Floating</span>
                    ) : license.hwidBinding ? (
                      <Badge variant="success" className="text-[9px]">Bound</Badge>
                    ) : (
                      <Badge variant="muted" className="text-[9px]">Unbound</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">{license.expiresAt ? formatDate(license.expiresAt) : "Lifetime"}</td>
                  <td className="px-4 py-3 text-xs text-gray-500">{formatDate(license.createdAt)}</td>
                  <td className="px-4 py-3">
                    <LicenseActions license={{ id: license.id, status: license.status, hwidBinding: !!license.hwidBinding }} />
                  </td>
                </tr>
              ))}
              {licenses.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center text-sm text-gray-600">
                    No licenses match your filters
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

function StatusBadge({ status, isRedeemed }: { status: string; isRedeemed: boolean }) {
  if (status === "ACTIVE" && !isRedeemed) return <Badge variant="blue">Unredeemed</Badge>;
  if (status === "ACTIVE") return <Badge variant="success">Active</Badge>;
  if (status === "EXPIRED") return <Badge variant="warning">Expired</Badge>;
  return <Badge variant="danger">Revoked</Badge>;
}

function PlanBadge({ plan }: { plan: string }) {
  if (plan === "LIFETIME_PLUS") return <Badge variant="orange">Lifetime Plus</Badge>;
  if (plan === "PREMIUM") return <Badge variant="purple">Premium</Badge>;
  return <Badge variant="muted">{plan}</Badge>;
}