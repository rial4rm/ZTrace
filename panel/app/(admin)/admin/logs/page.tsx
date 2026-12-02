import { db } from "@/lib/db";
import { Activity, Clock3, ScrollText, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatRelative } from "@/lib/utils";
import { TableControls } from "@/components/admin/TableControls";
import { Suspense } from "react";

interface SearchParams {
  page?: string;
  q?: string;
  type?: string;
  userId?: string;
}

type LogRow = {
  id: string;
  type: string;
  message: string;
  ip: string | null;
  createdAt: Date;
  user: { username: string } | null;
};

export default async function LogsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page ?? "1"));
  const limit = 25;
  const search = sp.q?.trim() ?? "";

  const where = {
    ...(sp.type ? { type: sp.type as never } : {}),
    ...(sp.userId ? { userId: sp.userId } : {}),
    ...(search ? { message: { contains: search } } : {}),
  };

  const [logs, total] = await Promise.all([
    db.log.findMany({
      where,
      include: { user: { select: { username: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    db.log.count({ where }),
  ]);

  const totalPages = Math.ceil(total / limit);
  const authEvents = logs.filter((l) => l.type === "AUTH_SUCCESS" || l.type === "AUTH_FAIL").length;
  const commandEvents = logs.filter((l) => l.type === "COMMAND_QUEUED" || l.type === "COMMAND_RESULT").length;
  const latest = logs[0] ?? null;

  return (
    <div className="p-6 space-y-6 animate-fade-in-up">
      <section className="surface-hero p-5 md:p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="relative">
              <div className="absolute inset-0 bg-primary/20 rounded-xl blur-md" />
              <div className="relative flex items-center justify-center w-9 h-9 rounded-xl glass-green">
                <ScrollText className="w-4 h-4 text-primary" />
              </div>
            </div>
            <div>
              <h1 className="text-xl font-bold text-white tracking-tight">System Logs</h1>
              <p className="text-xs text-gray-500">Audit stream for auth, licensing, command, and token events</p>
            </div>
          </div>
          <div className="glass rounded-xl px-3 py-2 text-[11px] text-muted-foreground inline-flex items-center gap-2">
            <Clock3 className="w-3.5 h-3.5 text-primary" />
            Last event: {latest ? formatRelative(latest.createdAt) : "-"}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <MetricCard label="Total (Filtered)" value={String(total)} hint="Current query scope" icon={<Activity className="w-4 h-4 text-primary" />} />
        <MetricCard label="Auth Events" value={String(authEvents)} hint="On current page" icon={<ShieldCheck className="w-4 h-4 text-primary" />} />
        <MetricCard label="Command Events" value={String(commandEvents)} hint="On current page" icon={<Activity className="w-4 h-4 text-primary" />} />
        <MetricCard label="Page Size" value={String(limit)} hint="Rows per page" icon={<ScrollText className="w-4 h-4 text-primary" />} />
      </div>

      <Suspense fallback={<div className="h-10 surface-card animate-pulse" />}>
        <TableControls
          searchParam="q"
          searchPlaceholder="Search message..."
          filters={[
            {
              param: "type",
              label: "Type",
              options: [
                { value: "AUTH_SUCCESS", label: "Auth Success" },
                { value: "AUTH_FAIL", label: "Auth Fail" },
                { value: "LICENSE_CREATED", label: "License Created" },
                { value: "LICENSE_REVOKED", label: "License Revoked" },
                { value: "HWID_RESET", label: "HWID Reset" },
                { value: "COMMAND_QUEUED", label: "Command Queued" },
                { value: "COMMAND_RESULT", label: "Command Result" },
                { value: "DOWNLOAD", label: "Download" },
                { value: "TOKEN_GENERATED", label: "Token Generated" },
                { value: "TOKEN_REVOKED", label: "Token Revoked" },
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
        <div className="h-[520px] overflow-y-auto overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-white/[0.05]">
                {["Type", "Message", "User", "IP", "Time"].map((h) => (
                  <th key={h} className="text-left px-4 py-3 text-[10px] font-semibold text-gray-600 uppercase tracking-wider">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logs.map((log: LogRow) => (
                <tr key={log.id} className="border-b border-white/[0.03] hover:bg-white/[0.02] transition-colors">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <LogTypeBadge type={log.type} />
                  </td>
                  <td className="px-4 py-3 text-[12px] text-gray-300 max-w-sm">
                    <span className="line-clamp-2">{log.message}</span>
                  </td>
                  <td className="px-4 py-3 text-[12px] text-gray-500 whitespace-nowrap">{log.user?.username ?? "-"}</td>
                  <td className="px-4 py-3 text-[11px] font-mono text-gray-600 whitespace-nowrap">{log.ip ?? "-"}</td>
                  <td className="px-4 py-3 text-[11px] text-gray-600 whitespace-nowrap tabular-nums">{formatRelative(log.createdAt)}</td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-16 text-center text-sm text-gray-600">
                    No logs match your filters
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

const LOG_VARIANTS: Record<string, "success" | "danger" | "warning" | "muted" | "blue" | "purple" | "cyan"> = {
  AUTH_SUCCESS: "success",
  AUTH_FAIL: "danger",
  LICENSE_CREATED: "cyan",
  LICENSE_REVOKED: "danger",
  HWID_RESET: "warning",
  COMMAND_QUEUED: "blue",
  COMMAND_RESULT: "blue",
  DOWNLOAD: "purple",
  TOKEN_GENERATED: "purple",
  TOKEN_REVOKED: "warning",
};

function LogTypeBadge({ type }: { type: string }) {
  return (
    <Badge variant={(LOG_VARIANTS[type] as never) ?? "muted"} className="text-[9px] whitespace-nowrap px-1.5">
      {type.replace(/_/g, " ")}
    </Badge>
  );
}