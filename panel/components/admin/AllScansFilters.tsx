"use client";

import { SimpleSelect } from "@/components/ui/simple-select";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function AllScansFilters() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [q, setQ] = useState<string>(sp.get("q") ?? "");
  const timer = useRef<any>(null);

  useEffect(() => {
    const params = new URLSearchParams(sp.toString());
    if (q) params.set("q", q); else params.delete("q");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => router.replace(pathname + "?" + params.toString()), 250);
    return () => timer.current && clearTimeout(timer.current);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex items-center gap-2 min-w-max">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search by type or summary…"
        className="h-9 rounded-md bg-black/40 border border-white/10 px-2 text-sm min-w-[260px]"
      />
    </div>
  );
}

