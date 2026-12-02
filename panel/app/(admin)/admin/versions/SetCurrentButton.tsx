"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

export function SetCurrentButton({ versionId, version }: { versionId: string; version: string }) {
  const [loading, setLoading] = useState(false);

  async function handleClick() {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/versions/${versionId}/current`, { method: "PATCH" });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Failed"); return; }
      toast.success(`v${version} is now the current version`);
      window.location.reload();
    } catch { toast.error("Network error"); }
    finally   { setLoading(false); }
  }

  return (
    <button
      onClick={handleClick}
      disabled={loading}
      className="btn-surface h-7 px-3 text-[11px] font-medium disabled:opacity-40"
    >
      {loading && <Loader2 className="w-3 h-3 animate-spin" />}
      Set Current
    </button>
  );
}
