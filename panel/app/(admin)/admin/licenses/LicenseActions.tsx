"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Ban, CheckCircle, Trash2, Search } from "lucide-react";
import { toast } from "sonner";
import { DropdownActions } from "@/components/admin/DropdownActions";
import { DeleteConfirmDialog } from "@/components/admin/DeleteConfirmDialog";

interface Props {
  license: { id: string; status: string; hwidBinding: boolean };
}

export function LicenseActions({ license }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  async function doAction(action: string) {
    setLoading(action);
    try {
      const res = await fetch(`/api/admin/licenses/${license.id}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error ?? "Action failed"); return; }
      toast.success(data.message ?? `${action} done`);
      router.refresh();
    } catch { toast.error("Network error"); }
    finally  { setLoading(null); }
  }

  async function deleteLicense() {
    setLoading("delete");
    try {
      const res = await fetch(`/api/admin/licenses/${license.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error ?? "Delete failed"); return; }
      toast.success(data.message ?? "License deleted");
      router.refresh();
    } catch { toast.error("Network error"); }
    finally  { setLoading(null); }
  }

  async function queueScan(type: string, payload?: any) {
    setLoading(type);
    try {
      const res = await fetch(`/api/admin/commands`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ licenseId: license.id, type, ...(payload ? { payload } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error ?? "Queue failed"); return; }
      toast.success("Queued " + type);
    } catch { toast.error("Network error"); }
    finally { setLoading(null); }
  }

  return (
    <>
      <DropdownActions
        loading={loading}
        items={[
          {
            label:   "Run Unified Scan",
            icon:    Search,
            variant: "default" as const,
            loading: loading === "SCAN_UNIFIED",
            onClick: () => queueScan("SCAN_UNIFIED"),
            separator: true,
          },
          ...(license.hwidBinding ? [{
            label:   "Reset HWID",
            icon:    RefreshCw,
            variant: "warning" as const,
            loading: loading === "hwid_reset",
            onClick: () => doAction("hwid_reset"),
          }] : []),
          ...(license.status === "ACTIVE" ? [{
            label:   "Revoke",
            icon:    Ban,
            variant: "danger" as const,
            loading: loading === "revoke",
            onClick: () => doAction("revoke"),
          }] : [{
            label:   "Activate",
            icon:    CheckCircle,
            variant: "success" as const,
            loading: loading === "activate",
            onClick: () => doAction("activate"),
          }]),
          {
            label:     "Delete",
            icon:      Trash2,
            variant:   "danger" as const,
            separator: true,
            loading:   loading === "delete",
            onClick:   () => setDeleteOpen(true),
          },
        ]}
      />
      <DeleteConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete License"
        description="Permanently delete this license? This action cannot be undone."
        confirmLabel="Delete License"
        onConfirm={deleteLicense}
      />
    </>
  );
}
