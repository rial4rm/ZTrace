"use client";

import { useState, useRef } from "react";
import { Upload, Loader2, CheckCircle } from "lucide-react";
import { toast } from "sonner";

export function UploadVersionForm() {
  const [version,  setVersion]  = useState("");
  const [file,     setFile]     = useState<File | null>(null);
  const [loading,  setLoading]  = useState(false);
  const [success,  setSuccess]  = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!version.trim() || !file) {
      toast.error("Version string and file are required");
      return;
    }

    setLoading(true);
    setSuccess(false);
    try {
      const form = new FormData();
      form.append("version", version.trim());
      form.append("file",    file);

      const res = await fetch("/api/admin/versions", { method: "POST", body: form });
      const data = await res.json();

      if (!res.ok) { toast.error(data.error ?? "Upload failed"); return; }

      toast.success(`v${version} uploaded`);
      setSuccess(true);
      setVersion("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      window.location.reload();
    } catch { toast.error("Network error"); }
    finally   { setLoading(false); }
  }

  return (
    <form onSubmit={handleSubmit} className="surface-panel p-4">
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Upload New Version</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-gray-600">Version string</label>
          <input
            value={version}
            onChange={e => setVersion(e.target.value)}
            placeholder="e.g. 1.2.0"
            className="h-8 px-3 rounded-lg text-xs border border-white/10 bg-white/[0.02] text-gray-200 placeholder:text-gray-700 focus:outline-none focus:border-primary/30 w-36"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-gray-600">Executable (.exe)</label>
          <input
            ref={fileRef}
            type="file"
            accept=".exe"
            onChange={e => setFile(e.target.files?.[0] ?? null)}
            className="h-8 text-xs text-gray-400 file:mr-2 file:h-7 file:px-3 file:rounded-md file:border file:border-white/10 file:bg-white/[0.04] file:text-xs file:text-gray-300 file:cursor-pointer"
          />
        </div>

        <button
          type="submit"
          disabled={loading || !version.trim() || !file}
          className="btn-primary-soft h-8 px-4 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> :
           success  ? <CheckCircle className="w-3.5 h-3.5" /> :
                      <Upload className="w-3.5 h-3.5" />}
          {loading ? "Uploading..." : "Upload"}
        </button>
      </div>
    </form>
  );
}
