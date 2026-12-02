"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Key,
  Users,
  ScrollText,
  Download,
  LogOut,
  Terminal,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Search,
  FileJson,
  Search as SearchIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { signOut } from "next-auth/react";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

const USER_NAV: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Commands", href: "/dashboard/commands", icon: Terminal },
  { label: "Configs", href: "/dashboard/configs", icon: FileJson },
  { label: "Scanner", href: "/dashboard/scanner", icon: SearchIcon },
];

const ADMIN_MAIN_NAV: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Overview", href: "/admin", icon: LayoutDashboard },
  { label: "Commands", href: "/admin/commands", icon: Terminal },
  { label: "Configs", href: "/dashboard/configs", icon: FileJson },
  { label: "Scanner", href: "/admin/scanner", icon: SearchIcon },
];

const ADMIN_NAV: NavItem[] = [
  { label: "Licenses", href: "/admin/licenses", icon: Key },
  { label: "Users", href: "/admin/users", icon: Users },
  { label: "Versions", href: "/admin/versions", icon: Download },
  { label: "Logs", href: "/admin/logs", icon: ScrollText },
];

interface SidebarProps {
  user: { id: string; name?: string | null; image?: string | null; role: string };
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = "zerotrace:sidebar-collapsed";

export function Sidebar({ user }: SidebarProps) {
  const pathname = usePathname();
  const isAdmin = user.role === "ADMIN";
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState({
    main: true,
    admin: true,
  });

  function isActive(href: string) {
    // Root dashboard/admin items should only be active on exact match.
    if (href === "/dashboard" || href === "/admin") {
      return pathname === href;
    }
    return pathname === href || pathname.startsWith(href + "/");
  }

  const mainNav = isAdmin ? ADMIN_MAIN_NAV : USER_NAV;
  const filteredUserNav = mainNav.filter((item) =>
    item.label.toLowerCase().includes(query.toLowerCase())
  );
  const filteredAdminNav = ADMIN_NAV.filter((item) =>
    item.label.toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? "1" : "0");
    } catch {
      // Ignore storage access errors (private mode, disabled storage, etc.)
    }
  }, [collapsed]);

  return (
    <aside
      className={cn(
        "flex flex-col overflow-hidden",
        "h-[calc(100vh-16px)] my-2 ml-2 mr-1 rounded-2xl",
        "border border-white/[0.08] bg-[#07090f]/88 backdrop-blur-md",
        "shadow-[0_12px_36px_rgba(0,0,0,0.55)]",
        "transition-all duration-300",
        collapsed ? "w-[74px]" : "w-[244px]"
      )}
    >
      {/* Header */}
      <div
        className={cn(
          "h-16 px-3 border-b border-white/[0.07] shrink-0",
          collapsed ? "flex items-center justify-center" : "flex items-center gap-2.5"
        )}
      >
        <div className="w-9 h-9 rounded-lg border border-white/[0.08] bg-white/[0.02] flex items-center justify-center shrink-0 overflow-hidden">
          <Image
            src="/logo.png"
            alt="ZeroTrace logo"
            width={32}
            height={32}
            className="w-8 h-8 object-cover"
            priority
          />
        </div>

        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-white leading-tight">ZeroTrace</p>
            <p className="text-[10px] text-gray-500">Control Panel</p>
          </div>
        )}

        <button
          onClick={() => setCollapsed((v) => !v)}
          className={cn(
            "w-7 h-7 rounded-lg flex items-center justify-center shrink-0",
            "text-gray-600 hover:text-gray-300 hover:bg-white/[0.04] transition-colors",
            collapsed && "absolute top-4 right-2"
          )}
        >
          {collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Navigation */}
      <nav className={cn("flex-1 overflow-y-auto py-2.5 space-y-1.5", collapsed ? "px-2" : "px-2.5")}>
        {!collapsed && (
          <div className="px-1 mb-2">
            <div className="h-9 rounded-lg border border-white/[0.08] bg-black/40 flex items-center gap-2 px-2.5">
              <Search className="w-3.5 h-3.5 text-gray-600" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search tools..."
                className="bg-transparent border-0 outline-none w-full text-[12px] text-gray-300 placeholder:text-gray-600"
              />
            </div>
          </div>
        )}

        {!collapsed && (
          <button
            onClick={() => setExpanded((p) => ({ ...p, main: !p.main }))}
            className="w-full flex items-center justify-between px-2 py-1 rounded-md hover:bg-white/[0.03] transition-colors"
          >
            <NavHeading title="Main" />
            {expanded.main ? <ChevronUp className="w-3 h-3 text-gray-600 mr-1" /> : <ChevronDown className="w-3 h-3 text-gray-600 mr-1" />}
          </button>
        )}
        {(collapsed || expanded.main) &&
          filteredUserNav.map((item) => (
            <NavLink
              key={item.href}
              collapsed={collapsed}
              active={isActive(item.href)}
              href={item.href}
              label={item.label}
              icon={item.icon}
            />
          ))}

        {isAdmin && (
          <>
            <div className={cn("pt-2", collapsed && "flex items-center justify-center")}>
              {collapsed && <span className="w-1 h-1 rounded-full bg-white/20" />}
            </div>
            {!collapsed && (
              <button
                onClick={() => setExpanded((p) => ({ ...p, admin: !p.admin }))}
                className="w-full flex items-center justify-between px-2 py-1 rounded-md hover:bg-white/[0.03] transition-colors"
              >
                <NavHeading title="Administration" />
                {expanded.admin ? <ChevronUp className="w-3 h-3 text-gray-600 mr-1" /> : <ChevronDown className="w-3 h-3 text-gray-600 mr-1" />}
              </button>
            )}
            {(collapsed || expanded.admin) &&
              filteredAdminNav.map((item) => (
                <NavLink
                  key={item.href}
                  collapsed={collapsed}
                  active={isActive(item.href)}
                  href={item.href}
                  label={item.label}
                  icon={item.icon}
                />
              ))}
          </>
        )}
      </nav>

      {/* Footer / profile */}
      <div className="border-t border-white/[0.07] p-2.5 shrink-0 bg-black/20">
        {collapsed ? (
          <div className="rounded-lg border border-white/[0.08] bg-black/45 py-2 flex flex-col items-center gap-2">
            <Avatar className="w-9 h-9 ring-1 ring-white/10">
              <AvatarImage src={user.image ?? undefined} />
              <AvatarFallback className="text-[10px] bg-white/5 text-gray-300">
                {user.name?.slice(0, 2).toUpperCase() ?? "??"}
              </AvatarFallback>
            </Avatar>
            <button
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-600 hover:text-red-400 hover:bg-red-500/[0.08] transition-colors"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="rounded-lg border border-white/[0.08] bg-black/45 px-2.5 py-2 flex items-center gap-2.5">
            <div className="relative shrink-0">
              <Avatar className="w-8 h-8 ring-1 ring-white/10">
                <AvatarImage src={user.image ?? undefined} />
                <AvatarFallback className="text-[10px] bg-white/5 text-gray-300 font-semibold">
                  {user.name?.slice(0, 2).toUpperCase() ?? "??"}
                </AvatarFallback>
              </Avatar>
              <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-[1.5px] ring-[#0b0c12] bg-primary" />
            </div>

            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-medium text-gray-200 truncate">{user.name ?? "User"}</p>
              <p className="text-[10px] uppercase tracking-wider text-gray-500">
                {isAdmin ? "Admin" : "User"}
              </p>
            </div>

            <button
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="w-7 h-7 rounded-md flex items-center justify-center text-gray-600 hover:text-red-400 hover:bg-red-500/[0.08] transition-colors shrink-0"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

function NavHeading({ title }: { title: string }) {
  return (
    <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-gray-500 text-left">
      {title}
    </p>
  );
}

function NavLink({
  href,
  label,
  icon: Icon,
  active,
  collapsed,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  collapsed: boolean;
}) {
  return (
    <Link
      href={href}
      title={collapsed ? label : undefined}
      className={cn(
        "group relative rounded-lg border transition-all duration-150",
        "flex items-center gap-2.5",
        collapsed ? "h-11 justify-center px-0 rounded-xl" : "h-10 px-3",
        active
          ? "border-primary/35 bg-primary/[0.10]"
          : "border-transparent hover:bg-white/[0.04] hover:border-white/[0.08]"
      )}
    >
      {active && (
        <span
          className={cn(
            "absolute bg-primary",
            collapsed
              ? "bottom-1.5 left-1/2 -translate-x-1/2 w-4 h-[2px] rounded-full"
              : "left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 rounded-r-full"
          )}
        />
      )}
      <Icon
        className={cn(
          "w-4 h-4 shrink-0 transition-colors",
          active ? "text-primary" : "text-gray-500 group-hover:text-gray-300"
        )}
      />
      {!collapsed && (
        <span
          className={cn(
            "text-[13px] transition-colors",
            active ? "text-gray-100 font-medium" : "text-gray-400 group-hover:text-gray-200"
          )}
        >
          {label}
        </span>
      )}
    </Link>
  );
}
