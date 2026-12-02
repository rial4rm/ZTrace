"use client";

import { SimpleSelect } from "@/components/ui/simple-select";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

type Opt = { value: string; label: string };

const typeOptions: Opt[] = [
  { value: "", label: "All types" },
  ...["memory","file","prefetch","registry","eventlog","usn","dns","amcache","module","process","dir"].map(v => ({ value: v, label: v })),
];

const sevOptions: Opt[] = [
  { value: "", label: "All severities" },
  ...["critical","high","medium","low","info"].map(v => ({ value: v, label: v })),
];

const pageSizeOptions: Opt[] = [
  { value: "50", label: "50 / page" },
  { value: "100", label: "100 / page" },
  { value: "200", label: "200 / page" },
];

export function ScanDetailFilters() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [type, setType] = useState<string>(sp.get("type") ?? "");
  const [severity, setSeverity] = useState<string>(sp.get("severity") ?? "");
  const [q, setQ] = useState<string>(sp.get("q") ?? "");
  const [pageSize, setPageSize] = useState<string>(sp.get("pageSize") ?? "50");

  const timer = useRef<any>(null);
  const push = (next: URLSearchParams) => {
    router.replace(pathname + "?" + next.toString());
  };

  // Keep local state in sync if the URL params change externally (back/forward, links)
  useEffect(() => {
    const nextType = sp.get("type") ?? "";
    const nextSev = sp.get("severity") ?? "";
    const nextQ = sp.get("q") ?? "";
    const nextPageSize = sp.get("pageSize") ?? "50";
    if (nextType !== type) setType(nextType);
    if (nextSev !== severity) setSeverity(nextSev);
    if (nextQ !== q) setQ(nextQ);
    if (nextPageSize !== pageSize) setPageSize(nextPageSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp]); // depend on the params object so changes trigger a sync

  // Reactive search (debounced)
  useEffect(() => {
    const params = new URLSearchParams(sp.toString());
    if (type) params.set("type", type); else params.delete("type");
    if (severity) params.set("severity", severity); else params.delete("severity");
    if (q) params.set("q", q); else params.delete("q");
    if (pageSize && pageSize !== "50") params.set("pageSize", pageSize); else params.delete("pageSize");
    // Filter changes should always reset pagination to avoid blank pages.
    params.delete("page");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => push(params), 250);
    return () => timer.current && clearTimeout(timer.current);
  }, [type, severity, q, pageSize]); // eslint-disable-line react-hooks/exhaustive-deps

  const typeOpts = useMemo(() => typeOptions, []);
  const sevOpts = useMemo(() => sevOptions, []);
  const pageSizeOpts = useMemo(() => pageSizeOptions, []);

  return (
    <div className="flex flex-wrap gap-2 items-center min-w-max whitespace-nowrap">
      <SimpleSelect value={severity} onChange={setSeverity} options={sevOpts} />
      <SimpleSelect value={type} onChange={setType} options={typeOpts} />
      <SimpleSelect value={pageSize} onChange={setPageSize} options={pageSizeOpts} />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search…"
        className="h-8 rounded-md bg-black/40 border border-white/10 px-2 text-xs flex-1 min-w-[160px]"
      />
    </div>
  );
}

