import { redirect } from "next/navigation";
import Image from "next/image";
import { auth, signIn } from "@/lib/auth";
import { Zap } from "lucide-react";
import { DiscordSignInButton } from "@/components/auth/DiscordSignInButton";

export default async function LoginPage() {
  const session = await auth();
  if (session?.user) redirect("/dashboard");

  return (
    <div className="min-h-screen flex items-center justify-center relative overflow-hidden bg-noise-soft bg-vignette">

      {/* ── Ambient orbs ── */}
      <div className="absolute top-1/4 -left-32 w-[500px] h-[500px] bg-primary/10 rounded-full blur-[100px] animate-orb-float   pointer-events-none" />
      <div className="absolute bottom-1/4 -right-32 w-[400px] h-[400px] bg-primary/7  rounded-full blur-[100px] animate-orb-float-b pointer-events-none" />
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="w-[700px] h-[300px] bg-primary/5 rounded-full blur-[80px] animate-orb-pulse" />
      </div>

      {/* ── Card ── */}
      <div className="relative z-10 w-full max-w-sm px-5 animate-fade-in-up">
        <div className="flex justify-center mb-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[10px] text-primary animate-bob-slow">
            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
            Secure Discord OAuth
          </div>
        </div>

        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <div className="relative mb-4 animate-bob-slow">
            <div className="absolute inset-0 bg-primary/25 rounded-2xl blur-xl scale-110" />
            <div className="relative flex items-center justify-center w-20 h-20 rounded-2xl border border-white/10 bg-black/30 overflow-hidden animate-soft-glow">
              <Image
                src="/logo.png"
                alt="ZeroTrace logo"
                width={72}
                height={72}
                className="w-[72px] h-[72px] object-cover"
                priority
              />
            </div>
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">ZeroTrace</h1>
          <p className="text-xs text-gray-500 mt-1 tracking-wide">Control Panel</p>
        </div>

        {/* Glass card */}
        <div className="glass rounded-2xl p-7 interactive-panel transition-transform duration-200 hover:-translate-y-0.5">
          <div className="mb-6 text-center">
            <h2 className="text-sm font-semibold text-white">Sign in to continue</h2>
            <p className="text-xs text-gray-500 mt-1">Authenticate with your Discord account</p>
          </div>

          <form
            action={async () => {
              "use server";
              await signIn("discord", { redirectTo: "/dashboard" });
            }}
          >
            <DiscordSignInButton />
          </form>

          <div className="mt-5 flex items-center gap-2 text-[11px] text-gray-600">
            <Zap className="w-3 h-3 text-primary/50 flex-shrink-0" />
            <span>Authentication handled securely via Discord OAuth2</span>
          </div>
        </div>

        <p className="text-center text-[11px] text-gray-700 mt-5">
          ZeroTrace Panel &copy; {new Date().getFullYear()}
        </p>
      </div>
    </div>
  );
}
