"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, UserIcon, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { DropdownActions } from "@/components/admin/DropdownActions";
import { DeleteConfirmDialog } from "@/components/admin/DeleteConfirmDialog";

interface Props {
  user: { id: string; role: string; username: string };
}

export function UserActions({ user }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  async function patch(action: string, extra?: object) {
    setLoading(action);
    try {
      const res = await fetch(`/api/admin/users/${user.id}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ action, ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error ?? "Action failed"); return; }
      toast.success(data.message ?? "Done");
      router.refresh();
    } catch { toast.error("Network error"); }
    finally  { setLoading(null); }
  }

  async function deleteUser() {
    setLoading("delete");
    try {
      const res = await fetch(`/api/admin/users/${user.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error ?? "Delete failed"); return; }
      toast.success("User deleted");
      router.refresh();
    } catch { toast.error("Network error"); }
    finally  { setLoading(null); }
  }

  return (
    <>
      <DropdownActions
        loading={loading}
        items={[
          {
            label:    "Set as Admin",
            icon:     ShieldCheck,
            variant:  "purple" as const,
            loading:  loading === "set_role",
            disabled: user.role === "ADMIN",
            onClick:  () => patch("set_role", { role: "ADMIN" }),
          },
          {
            label:    "Set as User",
            icon:     UserIcon,
            variant:  "default" as const,
            loading:  loading === "set_role",
            disabled: user.role === "USER",
            onClick:  () => patch("set_role", { role: "USER" }),
          },
          {
            label:     "Delete User",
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
        title="Delete User"
        description={`Delete "${user.username}"? All their licenses and logs will be removed.`}
        confirmLabel="Delete User"
        onConfirm={deleteUser}
      />
    </>
  );
}
