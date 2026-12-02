"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  WIPE_MEMORY_RAW_CATEGORIES,
  getWipeRawCategoryForProcess,
} from "@/lib/wipe-memory-raw";

interface WipeRawProcessSelectProps {
  value: string;
  onChange: (processName: string) => void;
  disabled?: boolean;
}

type MenuGeom = { top: number; left: number; width: number; maxHeight: number };

export function WipeRawProcessSelect({ value, onChange, disabled }: WipeRawProcessSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuGeom, setMenuGeom] = useState<MenuGeom | null>(null);
  const activeCat = getWipeRawCategoryForProcess(value);

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn || !open) return;
    const r = btn.getBoundingClientRect();
    const margin = 6;
    const pad = 12;
    const spaceBelow = window.innerHeight - r.bottom - margin - pad;
    const spaceAbove = r.top - margin - pad;
    const preferBelow = spaceBelow >= 160 || spaceBelow >= spaceAbove;
    const maxHeight = Math.min(
      320,
      Math.max(140, preferBelow ? spaceBelow : spaceAbove),
    );
    const top = preferBelow ? r.bottom + margin : Math.max(pad, r.top - margin - maxHeight);
    setMenuGeom({
      top,
      left: r.left,
      width: Math.max(r.width, 200),
      maxHeight,
    });
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuGeom(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onScroll = () => updatePosition();
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const menu =
    open &&
    menuGeom &&
    typeof document !== "undefined" &&
    createPortal(
      <div
        ref={menuRef}
        role="listbox"
        className={cn(
          "fixed z-[200] overflow-y-auto rounded-lg border shadow-xl",
          "border-white/[0.12] bg-[#090d14] backdrop-blur-md",
          "shadow-[0_20px_50px_rgba(0,0,0,0.65)]",
        )}
        style={{
          top: menuGeom.top,
          left: menuGeom.left,
          width: menuGeom.width,
          maxHeight: menuGeom.maxHeight,
        }}
      >
          {WIPE_MEMORY_RAW_CATEGORIES.map((cat) => (
            <div key={cat.id} className="border-b border-white/[0.06] last:border-0">
              <div className="sticky top-0 z-[1] px-2.5 py-2 bg-[#0c1018] border-b border-white/[0.06]">
                <p className="text-[10px] font-semibold text-orange-400/90 uppercase tracking-wider">
                  {cat.title}
                </p>
                <p className="text-[9px] text-gray-500 leading-snug mt-1">{cat.blurb}</p>
              </div>
              <div className="py-1 px-1">
                {cat.processes.map((p) => {
                  const selected = p === value;
                  return (
                    <button
                      key={p}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onChange(p);
                        setOpen(false);
                      }}
                      className={cn(
                        "w-full text-left rounded-md px-2.5 py-1.5 text-xs font-mono transition-colors",
                        selected
                          ? "bg-orange-500/15 text-orange-300"
                          : "text-gray-300 hover:bg-white/[0.08]",
                      )}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
      </div>,
      document.body,
    );

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={cn(
          "w-full flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors",
          "border-white/[0.08] bg-black/50 hover:border-orange-500/25 hover:bg-black/60",
          "focus:outline-none focus:ring-1 focus:ring-orange-500/40",
          disabled && "opacity-50 cursor-not-allowed pointer-events-none",
        )}
      >
        <div className="min-w-0 flex-1">
          <p className="text-xs font-mono font-medium text-gray-200 truncate">{value}</p>
          {activeCat && (
            <p className="text-[9px] text-gray-500 truncate mt-0.5">{activeCat.title}</p>
          )}
        </div>
        <ChevronDown
          className={cn("w-3.5 h-3.5 text-gray-500 shrink-0 transition-transform", open && "rotate-180")}
        />
      </button>
      {menu}
    </div>
  );
}
