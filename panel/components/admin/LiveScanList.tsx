"use client";

import { useEffect, useMemo, useState } from "react";
import { ToggleLeft, ToggleRight, Wifi, WifiOff } from "lucide-react";
import { ScanList } from "@/components/admin/ScanList";

type Scan = {
  id: string;
  licenseId: string;
  type: string;
  summary: string | null;
  countsJson: Record<string, number> | null;
  startedAt: string | Date;
  completedAt: string | Date | null;
};

export function LiveScanList({
  initialScans,
  detailBasePath,
  sseUrl,
}: {
  initialScans: Scan[];
  detailBasePath: string;
  sseUrl: string;
}) {
  const [scans, setScans] = useState<Scan[]>(initialScans);
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveEnabled, setLiveEnabled] = useState(true);

  useEffect(() => {
    setScans(initialScans);
  }, [initialScans]);

  useEffect(() => {
    if (!liveEnabled) {
      setLiveConnected(false);
      return;
    }

    const source = new EventSource(sseUrl);

    source.addEventListener("snapshot", (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data);
        if (Array.isArray(payload?.scans)) {
          setScans(payload.scans);
          setLiveConnected(true);
        }
      } catch {
        // fallback to initial server snapshot
      }
    });

    source.addEventListener("open", () => setLiveConnected(true));
    source.addEventListener("error", () => setLiveConnected(false));

    return () => {
      source.close();
      setLiveConnected(false);
    };
  }, [sseUrl, liveEnabled]);

  const statusText = useMemo(() => {
    if (!liveEnabled) return "Live updates paused";
    return liveConnected ? "Live updates connected" : "Live reconnecting...";
  }, [liveConnected, liveEnabled]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
          {!liveEnabled ? (
            <WifiOff className="w-3.5 h-3.5 text-gray-500" />
          ) : liveConnected ? (
            <Wifi className="w-3.5 h-3.5 text-primary" />
          ) : (
            <WifiOff className="w-3.5 h-3.5 text-gray-500" />
          )}
          {statusText}
        </div>
        <button
          type="button"
          onClick={() => setLiveEnabled((v) => !v)}
          className="btn-surface h-6 px-2 text-[10px]"
        >
          {liveEnabled ? <ToggleRight className="w-3.5 h-3.5 text-primary" /> : <ToggleLeft className="w-3.5 h-3.5" />}
          Live
        </button>
      </div>
      <ScanList scans={scans} detailBasePath={detailBasePath} />
    </div>
  );
}