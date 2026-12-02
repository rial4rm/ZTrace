"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ActionItem {
  label:     string;
  icon:      React.ComponentType<{ className?: string }>;
  onClick:   () => void | Promise<void>;
  variant?:  "default" | "danger" | "warning" | "success" | "purple";
  loading?:  boolean;
  disabled?: boolean;
  separator?: boolean; // separator BEFORE this item
}

interface DropdownActionsProps {
  items:    ActionItem[];
  loading?: string | null;
}

const VARIANT_STYLES: Record<string, string> = {
  default: "text-gray-400 hover:text-gray-100 hover:bg-white/[0.05]",
  danger:  "text-red-400/80   hover:text-red-300   hover:bg-red-500/[0.08]",
  warning: "text-amber-400/80 hover:text-amber-300 hover:bg-amber-500/[0.08]",
  success: "text-emerald-400/80 hover:text-emerald-300 hover:bg-emerald-500/[0.08]",
  purple:  "text-violet-400/80 hover:text-violet-300 hover:bg-violet-500/[0.08]",
};

export function DropdownActions({ items, loading }: DropdownActionsProps) {
  const [open, setOpen]           = useState(false);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const triggerRef                = useRef<HTMLButtonElement>(null);
  const menuRef                   = useRef<HTMLDivElement>(null);
  const isAnyLoading              = !!loading || items.some(i => i.loading);

  function openMenu() {
    if (!triggerRef.current) return;
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current.getBoundingClientRect();
    setMenuStyle({
      position: "fixed",
      top:      rect.bottom + 4,
      right:    window.innerWidth - rect.right,
      zIndex:   9999,
    });
    setOpen(true);
  }

  /* close on outside click */
  useEffect(() => {
    if (!open) return;
    function handler(e: MouseEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  /* close on Escape */
  useEffect(() => {
    if (!open) return;
    function handler(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open]);

  /* close on scroll (reposition would drift) */
  useEffect(() => {
    if (!open) return;
    const handler = () => setOpen(false);
    window.addEventListener("scroll", handler, true);
    return () => window.removeEventListener("scroll", handler, true);
  }, [open]);

  const menu = open && (
    <div
      ref={menuRef}
      style={menuStyle}
      className={cn(
        "py-1.5 rounded-xl min-w-[176px]",
        "bg-[#0c0e15]/95 backdrop-blur-xl",
        "border border-white/[0.08]",
        "shadow-[0_8px_32px_rgba(0,0,0,0.7),0_0_0_0.5px_rgba(255,255,255,0.04)_inset]",
        "animate-fade-in-up origin-top-right",
      )}
    >
      {items.map((item, idx) => {
        const Icon  = item.icon;
        const style = VARIANT_STYLES[item.variant ?? "default"];
        return (
          <div key={idx}>
            {item.separator && (
              <div className="my-1 mx-2 h-px bg-white/[0.06]" />
            )}
            <button
              disabled={item.disabled || item.loading || isAnyLoading}
              onClick={async () => {
                setOpen(false);
                await item.onClick();
              }}
              className={cn(
                "w-full flex items-center gap-2.5 px-3 py-2 text-[11px] font-medium",
                "transition-colors duration-100 disabled:opacity-40 disabled:cursor-not-allowed",
                style,
              )}
            >
              {item.loading
                ? <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" />
                : <Icon className="w-3.5 h-3.5 flex-shrink-0" />}
              {item.label}
            </button>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="relative inline-block">
      <button
        ref={triggerRef}
        onClick={openMenu}
        disabled={isAnyLoading}
        className={cn(
          "flex items-center justify-center w-8 h-8 rounded-lg transition-all duration-150",
          "border border-transparent text-gray-600",
          "hover:border-white/[0.08] hover:bg-white/[0.04] hover:text-gray-300",
          open && "border-white/[0.08] bg-white/[0.04] text-gray-300",
          "disabled:opacity-40 disabled:cursor-not-allowed",
        )}
        aria-label="More actions"
      >
        {isAnyLoading
          ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
          : <MoreHorizontal className="w-3.5 h-3.5" />}
      </button>

      {/* Render menu via portal to escape overflow:hidden ancestors */}
      {typeof document !== "undefined" && menu
        ? createPortal(menu, document.body)
        : null}
    </div>
  );
}
