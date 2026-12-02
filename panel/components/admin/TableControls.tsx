"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useTransition, useState, useEffect } from "react";
import { Search, X, ChevronLeft, ChevronRight, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { SimpleSelect } from "@/components/ui/simple-select";

export interface FilterConfig {
  param:   string;
  label:   string;
  options: { value: string; label: string }[];
}

interface TableControlsProps {
  searchParam?:       string;
  searchPlaceholder?: string;
  filters?:           FilterConfig[];
  total:              number;
  page:               number;
  limit:              number;
  totalPages:         number;
}

export function TableControls({
  searchParam       = "q",
  searchPlaceholder = "Searchâ€¦",
  filters           = [],
  total,
  page:             _serverPage,
  limit,
  totalPages:       _serverTotalPages,
}: TableControlsProps) {
  const router      = useRouter();
  const pathname    = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [localSearch, setLocalSearch] = useState(searchParams.get(searchParam) ?? "");

  // Always derive page + totalPages from live URL so pagination stays in sync
  const page       = Math.max(1, parseInt(searchParams.get("page") ?? String(_serverPage)));
  const totalPages = _serverTotalPages;

  /* â”€â”€ URL helpers â”€â”€ */
  const push = useCallback((params: URLSearchParams) => {
    startTransition(() => router.push(`${pathname}?${params.toString()}`));
  }, [router, pathname]);

  const updateParam = useCallback((key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value); else params.delete(key);
    params.delete("page");
    push(params);
  }, [searchParams, push]);

  const goToPage = useCallback((p: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(p));
    push(params);
  }, [searchParams, push]);

  const clearAll = useCallback(() => {
    setLocalSearch("");
    startTransition(() => router.push(pathname));
  }, [router, pathname]);

  /* â”€â”€ Debounced search â”€â”€ */
  useEffect(() => {
    const t = setTimeout(() => updateParam(searchParam, localSearch || null), 360);
    return () => clearTimeout(t);
  }, [localSearch]); // eslint-disable-line react-hooks/exhaustive-deps

  /* â”€â”€ Pagination range â”€â”€ */
  const from    = total === 0 ? 0 : Math.min((page - 1) * limit + 1, total);
  const to      = Math.min(page * limit, total);
  const pages: (number | "â€¦")[] = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (page > 3) pages.push("â€¦");
    for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) pages.push(i);
    if (page < totalPages - 2) pages.push("â€¦");
    pages.push(totalPages);
  }

  const hasActiveFilters =
    !!localSearch || filters.some(f => !!searchParams.get(f.param));

  return (
    <div className="surface-panel p-3 md:p-4 space-y-3">

      {/* â”€â”€ Top row: search + filters â”€â”€ */}
      <div className="flex flex-wrap items-center gap-2">

        {/* Search */}
        <div className="relative flex-1 min-w-[180px] max-w-[260px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-600 pointer-events-none" />
          <input
            value={localSearch}
            onChange={e => setLocalSearch(e.target.value)}
            placeholder={searchPlaceholder}
            className={cn(
              "w-full h-8 pl-8 pr-7 rounded-lg border border-white/10 bg-white/[0.02]",
              "text-xs text-gray-300 placeholder:text-gray-600",
              "focus:outline-none focus:ring-1 focus:ring-primary/30 focus:border-primary/30",
              "transition-all duration-150",
            )}
          />
          {localSearch && (
            <button
              onClick={() => { setLocalSearch(""); updateParam(searchParam, null); }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-600 hover:text-gray-300 transition-colors"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Filter selects */}
        {filters.length > 0 && (
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-3 h-3 text-gray-700 flex-shrink-0" />
            {filters.map(f => {
              const current = searchParams.get(f.param) ?? "";
              const active  = !!current;
              return (
                <SimpleSelect
                  key={f.param}
                  value={current}
                  onChange={(value) => updateParam(f.param, value || null)}
                  className={cn(active ? "ring-1 ring-primary/20 rounded-lg" : "")}
                  options={[
                    { value: "", label: f.label },
                    ...f.options.map((o) => ({ value: o.value, label: o.label })),
                  ]}
                />
              );
            })}
          </div>
        )}

        {/* Clear */}
        {hasActiveFilters && (
          <button
            onClick={clearAll}
            className="btn-surface h-8 px-2.5 text-[11px]"
          >
            Clear
          </button>
        )}

        {/* Loading spinner */}
        {isPending && (
          <div className="w-3.5 h-3.5 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
        )}
      </div>

      {/* â”€â”€ Bottom row: count + pagination (always when records exist) â”€â”€ */}
      {total > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-[11px] text-gray-600">
            {totalPages > 1 ? (
              <>
                <span className="text-gray-400 font-medium tabular-nums">{from}â€“{to}</span>
                {" "}of{" "}
                <span className="text-gray-400 font-medium tabular-nums">{total}</span>
              </>
            ) : (
              <span className="text-gray-400 font-medium tabular-nums">{total}</span>
            )}
            {" "}records
          </p>

          <div className="flex items-center gap-1">
            <button
              disabled={page <= 1}
              onClick={() => goToPage(page - 1)}
              className="btn-surface h-7 px-2.5 text-[11px] disabled:opacity-25 disabled:cursor-not-allowed gap-1"
            >
              <ChevronLeft className="w-3 h-3" />
              Prev
            </button>

            {totalPages > 1 && pages.map((p, i) =>
              p === "â€¦" ? (
                <span key={`ell-${i}`} className="w-6 text-center text-[11px] text-gray-700">â€¦</span>
              ) : (
                <button
                  key={p}
                  onClick={() => goToPage(p as number)}
                  className={cn(
                    "w-7 h-7 rounded-md text-[11px] font-medium transition-all border",
                    p === page
                      ? "bg-primary/15 border border-primary/30 text-primary"
                      : "border-white/10 bg-white/[0.02] text-gray-500 hover:text-gray-200 hover:bg-white/[0.05]",
                  )}
                >
                  {p}
                </button>
              )
            )}

            {totalPages <= 1 && (
              <span className="px-2 text-[11px] text-gray-600 tabular-nums">Page 1 of 1</span>
            )}

            <button
              disabled={page >= totalPages || totalPages <= 1}
              onClick={() => goToPage(page + 1)}
              className="btn-surface h-7 px-2.5 text-[11px] disabled:opacity-25 disabled:cursor-not-allowed gap-1"
            >
              Next
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
