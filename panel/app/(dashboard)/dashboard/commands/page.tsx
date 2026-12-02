import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { Sparkles, Terminal, Zap } from "lucide-react";
import { CommandPanel } from "@/app/(admin)/admin/commands/CommandPanel";

export const metadata = { title: "Commands — ZeroTrace" };

export default async function UserCommandsPage({
  searchParams,
}: {
  searchParams: Promise<{ license?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { license: preSelected } = await searchParams;

  // Users can only command their own licenses.
  const licenses = await db.license.findMany({
    where: { userId: session.user.id },
    select: {
      id:     true,
      key:    true,
      plan:   true,
      status: true,
      user:   { select: { username: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <div className="p-6 space-y-6 animate-fade-in-up">
      <section className="surface-hero p-5 md:p-6">
        <div className="relative z-10 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[10px] text-primary mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              Command Automation
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Command Center</h1>
            <p className="text-xs text-gray-400 mt-1">Queue cleaner actions for your active license and monitor execution history.</p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/dashboard" className="btn-surface h-9 px-3 text-xs">Back to Dashboard</Link>
            <div className="flex items-center gap-1.5 px-3 py-1.5 glass rounded-lg text-[11px] text-primary font-medium">
              <Zap className="w-3 h-3" />
              Live polling
            </div>
          </div>
        </div>
      </section>

      <div className="surface-panel">
        <CommandPanel
          licenses={licenses}
          initialLicenseId={preSelected ?? licenses.find((l) => l.status === "ACTIVE")?.id ?? null}
          apiBase="/api/dashboard/commands"
          showLicenseSelector={false}
        />
      </div>
    </div>
  );
}
