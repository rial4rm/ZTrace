import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { Sidebar } from "@/components/Sidebar";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  return (
    <div className="flex h-screen overflow-hidden relative bg-noise-soft bg-vignette">

      {/* ── Login-style ambient background ── */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div
          className="absolute top-1/4 -left-32 w-[560px] h-[560px] rounded-full animate-orb-pulse"
          style={{ background: "rgba(59,151,108,0.12)", filter: "blur(110px)" }}
        />
        <div
          className="absolute bottom-1/4 -right-32 w-[460px] h-[460px] rounded-full animate-orb-pulse"
          style={{ background: "rgba(59,151,108,0.08)", filter: "blur(100px)" }}
        />
        <div className="absolute inset-0 flex items-center justify-center">
          <div
            className="w-[820px] h-[360px] rounded-full animate-orb-pulse"
            style={{ background: "rgba(96,165,250,0.06)", filter: "blur(84px)" }}
          />
        </div>
        <div className="absolute inset-0 bg-dot-grid opacity-55" />
      </div>

      {/* ── Sidebar ── */}
      <div className="relative z-20 flex-shrink-0 sidebar-edge">
        <Sidebar
          user={{
            id:    session.user.id,
            name:  session.user.name,
            image: session.user.image,
            role:  session.user.role,
          }}
        />
      </div>

      {/* ── Main content ── */}
      <main className="flex-1 overflow-y-auto relative z-10">
        {children}
      </main>
    </div>
  );
}
