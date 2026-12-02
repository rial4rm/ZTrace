"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Search, X } from "lucide-react";
import { SimpleSelect } from "@/components/ui/simple-select";

export function ConfigFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const currentQ = searchParams.get("q") ?? "";

  useEffect(() => {
    setQ(currentQ);
  }, [currentQ]);

  useEffect(() => {
    const t = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (q.trim()) params.set("q", q.trim());
      else params.delete("q");
      params.delete("page");
      const next = params.toString();
      const curr = searchParams.toString();
      if (next !== curr) {
        startTransition(() => router.push(`${pathname}?${next}`));
      }
    }, 280);
    return () => clearTimeout(t);
  }, [q, pathname, router, searchParams, currentQ]);

  function setParam(key: string, value: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    params.delete("page");
    startTransition(() => router.push(`${pathname}?${params.toString()}`));
  }

  const ran = searchParams.get("ran") ?? "";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[220px] flex-1 max-w-[360px]">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-600" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search config, description, owner…"
          className="h-8 w-full rounded-lg border border-white/10 bg-white/[0.02] pl-8 pr-8 text-xs text-gray-300 outline-none placeholder:text-gray-600 focus:border-primary/30"
        />
        {q && (
          <button
            type="button"
            onClick={() => setQ("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-600 hover:text-gray-300"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <SimpleSelect
        value={ran}
        onChange={(v) => setParam("ran", v || null)}
        options={[
          { value: "", label: "Execution: All" },
          { value: "yes", label: "Execution: Ran" },
          { value: "no", label: "Execution: Never" },
        ]}
      />

      {isPending && <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary/20 border-t-primary" />}
    </div>
  );
}
