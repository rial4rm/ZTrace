import { db } from "@/lib/db";
import { ShieldCheck, UserCog, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatDate } from "@/lib/utils";
import { TableControls } from "@/components/admin/TableControls";
import { UserActions } from "./UserActions";
import { Suspense } from "react";

interface SearchParams {
  page?: string;
  q?: string;
  role?: string;
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page ?? "1"));
  const limit = 20;
  const search = sp.q?.trim() ?? "";
  const role = sp.role as "ADMIN" | "USER" | undefined;

  const where = {
    ...(role ? { role } : {}),
    ...(search
      ? {
          OR: [{ username: { contains: search } }, { discordId: { contains: search } }],
        }
      : {}),
  };

  const [users, total] = await Promise.all([
    db.user.findMany({
      where,
      include: {
        licenses: { select: { id: true, status: true, plan: true } },
        _count: { select: { logs: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.user.count({ where }),
  ]);

  const totalPages = Math.ceil(total / limit);
  const adminCount = users.filter((u) => u.role === "ADMIN").length;
  const activeLicensedCount = users.filter((u) => u.licenses.some((l) => l.status === "ACTIVE")).length;
  const totalEvents = users.reduce((acc, u) => acc + u._count.logs, 0);

  return (
    <div className="p-6 space-y-6 animate-fade-in-up">
      <section className="surface-hero p-5 md:p-6">
        <div className="flex items-start gap-3">
          <div className="relative">
            <div className="absolute inset-0 bg-primary/20 rounded-xl blur-md" />
            <div className="relative flex items-center justify-center w-9 h-9 rounded-xl glass-green">
              <Users className="w-4 h-4 text-primary" />
            </div>
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">Users</h1>
            <p className="text-xs text-gray-500">Manage roles, license ownership, and account activity signals</p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <MetricCard label="Total (Filtered)" value={String(total)} hint="Current query scope" icon={<Users className="w-4 h-4 text-primary" />} />
        <MetricCard label="Admins" value={String(adminCount)} hint="On current page" icon={<ShieldCheck className="w-4 h-4 text-primary" />} />
        <MetricCard label="Active Licensed" value={String(activeLicensedCount)} hint="Users with active key" icon={<UserCog className="w-4 h-4 text-primary" />} />
        <MetricCard label="Events" value={String(totalEvents)} hint="Logs on current page" icon={<ShieldCheck className="w-4 h-4 text-primary" />} />
      </div>

      <Suspense fallback={<div className="h-10 surface-card animate-pulse" />}>
        <TableControls
          searchParam="q"
          searchPlaceholder="Search username or Discord ID..."
          filters={[
            {
              param: "role",
              label: "Role",
              options: [
                { value: "ADMIN", label: "Admin" },
                { value: "USER", label: "User" },
              ],
            },
          ]}
          total={total}
          page={page}
          limit={limit}
          totalPages={totalPages}
        />
      </Suspense>

      <div className="surface-table overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-white/[0.05]">
                {["User", "Role", "Discord ID", "License", "Events", "Joined", ""].map((h) => (
                  <th key={h} className="text-left px-4 py-3 text-[10px] font-semibold text-gray-600 uppercase tracking-wider whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const activeLicense = user.licenses.find((l) => l.status === "ACTIVE");
                const expiredCount = user.licenses.filter((l) => l.status === "EXPIRED").length;
                return (
                  <tr key={user.id} className="border-b border-white/[0.03] hover:bg-white/[0.02] transition-colors group">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar className="w-8 h-8 ring-1 ring-white/10">
                          <AvatarImage src={user.avatar ?? undefined} />
                          <AvatarFallback className="text-[10px] bg-white/5 text-gray-400 font-bold">
                            {user.username.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <p className="text-[13px] font-semibold text-gray-200 leading-tight">{user.username}</p>
                          <p className="text-[10px] text-gray-600 leading-tight">{user.id.slice(0, 8)}...</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {user.role === "ADMIN" ? <Badge variant="purple">Admin</Badge> : <Badge variant="muted">User</Badge>}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-gray-500">{user.discordId}</td>
                    <td className="px-4 py-3">
                      {activeLicense ? (
                        <div className="flex items-center gap-1.5">
                          <Badge variant="success" className="text-[9px]">Active</Badge>
                          <span className="text-[11px] text-gray-500 capitalize">{activeLicense.plan.toLowerCase()}</span>
                        </div>
                      ) : expiredCount > 0 ? (
                        <Badge variant="warning" className="text-[9px]">{expiredCount} expired</Badge>
                      ) : (
                        <span className="text-[11px] text-gray-700 italic">None</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs tabular-nums font-medium ${user._count.logs > 50 ? "text-blue-400" : "text-gray-500"}`}>
                        {user._count.logs}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">{formatDate(user.createdAt)}</td>
                    <td className="px-4 py-3">
                      <UserActions user={{ id: user.id, role: user.role, username: user.username }} />
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-16 text-center text-sm text-gray-600">
                    No users match your filters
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