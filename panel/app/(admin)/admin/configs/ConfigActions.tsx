"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Share2, Share, Play, Eye, Pencil, ArrowUp, ArrowDown } from "lucide-react";
import { toast } from "sonner";
import { DropdownActions } from "@/components/admin/DropdownActions";
import { DeleteConfirmDialog } from "@/components/admin/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const COMMAND_GROUPS = [
  {
    title: "System Cleanup",
    commands: [
      "CLEAN_TEMP",
      "CLEAN_PREFETCH",
      "CLEAN_CRASHDUMPS",
      "CLEAN_RECENT_DOCS",
      "CLEAN_EVENTLOGS",
      "DROP_EVENTS",
      "CLEAN_DNS",
      "CLEAN_GC",
      "CLEAN_ALL",
    ],
  },
  {
    title: "Browser / App Traces",
    commands: [
      "CLEAN_BROWSER_CACHE",
      "CLEAN_BROWSER_DATA",
      "CLEAN_BROWSER_HISTORY",
      "CLEAN_STEAM",
      "CLEAN_DEFENDER",
      "CLEAN_NVIDIA_TS",
      "CLEAN_NIRSOFT",
      "CLEAN_OSFORENSICS",
    ],
  },
  {
    title: "Registry / Deep Artifacts",
    commands: [
      "CLEAN_REGISTRY",
      "CLEAN_USER_ASSIST",
      "CLEAN_EXTENDED_REGISTRY",
      "CLEAN_SHELL_BAGS",
      "CLEAN_ROBLOX_REGISTRY",
      "CLEAN_MRU_ALL",
      "CLEAN_SHIMCACHE",
      "CLEAN_USB_HISTORY",
      "CLEAN_USN_JOURNAL",
    ],
  },
  {
    title: "Memory Actions",
    commands: [
      "CLEAN_MEMORY",
      "CLEAN_MEM_9Z",
      "CLEAN_MEM_SKRIPT",
      "CLEAN_MEM_HX",
      "CLEAN_MEM_SUSANO",
      "CLEAN_MEM_TZ",
      "CLEAN_MEM_MACHO",
      "CLEAN_MEM_ROBLOX",
      "CLEAN_MEM_EULEN",
      "CLEAN_MEM_GOSTH",
      "CLEAN_MEM_KEYSER",
      "CLEAN_MEM_REDENGINE",
      "CLEAN_OVERWRITE_MEMORY",
    ],
  },
] as const;

const FALLBACK_ORDER = ["CLEAN_TEMP", "CLEAN_BROWSER_CACHE", "CLEAN_REGISTRY", "CLEAN_MEMORY"];

function extractActionOrder(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return FALLBACK_ORDER;
  const actions = (payload as { actions?: Array<{ type?: unknown; order?: unknown }> }).actions;
  if (!Array.isArray(actions) || actions.length === 0) return FALLBACK_ORDER;
  return actions
    .filter((a): a is { type: string; order?: unknown } => !!a && typeof a.type === "string")
    .sort((a, b) => {
      const ao = typeof a.order === "number" ? a.order : 9999;
      const bo = typeof b.order === "number" ? b.order : 9999;
      return ao - bo;
    })
    .map((a) => a.type);
}

interface Props {
  config: {
    id: string;
    isShared: boolean;
    isOwner: boolean;
    name: string;
    description: string | null;
    ownerName: string;
    updatedAt: string;
    payload: unknown;
  };
  mode?: "dropdown" | "card";
}

export function ConfigActions({ config, mode = "dropdown" }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState(config.name);
  const [editDescription, setEditDescription] = useState(config.description ?? "");
  const [editSelectedCommands, setEditSelectedCommands] = useState<string[]>(() => extractActionOrder(config.payload));

  const editPayload = useMemo(
    () => ({
      version: 1,
      tier: "LIFETIME_PLUS",
      entitlements: {
        memory_cleaning: true,
        raw_wipe: false,
        advanced_modules: true,
        priority_queue: true,
      },
      actions: editSelectedCommands.map((type, index) => ({
        order: index + 1,
        type,
      })),
    }),
    [editSelectedCommands]
  );
  const editPayloadText = useMemo(() => JSON.stringify(editPayload, null, 2), [editPayload]);

  async function patch(data: object, key: string) {
    setLoading(key);
    try {
      const res = await fetch(`/api/configs/${config.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? "Update failed");
        return;
      }
      toast.success("Config updated");
      router.refresh();
    } catch {
      toast.error("Network error");
    } finally {
      setLoading(null);
    }
  }

  async function remove() {
    setLoading("delete");
    try {
      const res = await fetch(`/api/configs/${config.id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? "Delete failed");
        return;
      }
      toast.success("Config deleted");
      router.refresh();
    } catch {
      toast.error("Network error");
    } finally {
      setLoading(null);
    }
  }

  async function runConfig() {
    setLoading("run");
    try {
      const res = await fetch(`/api/configs/${config.id}/run`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? "Run failed");
        return;
      }
      toast.success("Execution queued", {
        description: `${json.queued ?? 0} action(s) queued`,
      });
      router.refresh();
    } catch {
      toast.error("Network error");
    } finally {
      setLoading(null);
    }
  }

  function openEdit() {
    setEditName(config.name);
    setEditDescription(config.description ?? "");
    setEditSelectedCommands(extractActionOrder(config.payload));
    setEditOpen(true);
  }

  async function saveEdit() {
    setLoading("edit");
    try {
      const res = await fetch(`/api/configs/${config.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName,
          description: editDescription || null,
          payload: editPayload,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error ?? "Edit failed");
        return;
      }
      toast.success("Config saved");
      setEditOpen(false);
      router.refresh();
    } catch {
      toast.error("Network error");
    } finally {
      setLoading(null);
    }
  }

  function toggleEditCommand(command: string) {
    setEditSelectedCommands((prev) => {
      if (prev.includes(command)) return prev.filter((c) => c !== command);
      return [...prev, command];
    });
  }

  function moveEditCommand(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= editSelectedCommands.length) return;
    setEditSelectedCommands((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  return (
    <>
      {mode === "dropdown" ? (
        <DropdownActions
          loading={loading}
          items={[
            {
              label: "View Config",
              icon: Eye,
              variant: "default",
              onClick: () => setViewOpen(true),
            },
            ...(config.isOwner ? [{
              label: "Edit Config",
              icon: Pencil,
              variant: "default" as const,
              loading: loading === "edit",
              onClick: openEdit,
            }] : []),
            {
              label: "Run Config",
              icon: Play,
              variant: "success",
              loading: loading === "run",
              onClick: runConfig,
            },
            ...(config.isOwner ? [{
              label: config.isShared ? "Unshare" : "Share",
              icon: config.isShared ? Share : Share2,
              variant: "default" as const,
              loading: loading === "share",
              onClick: () => patch({ isShared: !config.isShared }, "share"),
            }] : []),
            ...(config.isOwner ? [{
              label: "Delete",
              icon: Trash2,
              variant: "danger" as const,
              separator: true,
              loading: loading === "delete",
              onClick: () => setDeleteOpen(true),
            }] : []),
          ]}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={runConfig}
            disabled={loading !== null}
            className="btn-primary-soft px-2.5 py-1 text-[11px] disabled:opacity-50"
          >
            Run
          </button>
          <button
            type="button"
            onClick={() => setViewOpen(true)}
            disabled={loading !== null}
            className="btn-surface px-2.5 py-1 text-[11px] disabled:opacity-50"
          >
            View
          </button>
          {config.isOwner && (
            <button
              type="button"
              onClick={openEdit}
              disabled={loading !== null}
              className="btn-surface px-2.5 py-1 text-[11px] disabled:opacity-50"
            >
              Edit
            </button>
          )}
          {config.isOwner && (
            <button
              type="button"
              onClick={() => patch({ isShared: !config.isShared }, "share")}
              disabled={loading !== null}
              className="btn-surface px-2.5 py-1 text-[11px] text-blue-300 border-blue-500/30 bg-blue-500/10 disabled:opacity-50"
            >
              {config.isShared ? "Unshare" : "Share"}
            </button>
          )}
          {config.isOwner && (
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              disabled={loading !== null}
              className="btn-surface px-2.5 py-1 text-[11px] text-red-300 border-red-500/30 bg-red-500/10 disabled:opacity-50"
            >
              Delete
            </button>
          )}
        </div>
      )}
      {config.isOwner && (
        <DeleteConfirmDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title="Delete Config"
          description="Delete this config payload? This cannot be undone."
          confirmLabel="Delete Config"
          onConfirm={remove}
        />
      )}
      <Dialog open={viewOpen} onOpenChange={setViewOpen}>
        <DialogContent className="max-w-3xl border-white/10 bg-[#0d1117]/95 backdrop-blur-xl sm:rounded-2xl zt-dialog-content">
          <DialogHeader>
            <DialogTitle className="text-white">{config.name}</DialogTitle>
            <DialogDescription>
              {config.description || "No description provided."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <span>Owner: {config.ownerName}</span>
              <span>â€¢</span>
              <span>Updated: {config.updatedAt}</span>
              <span>â€¢</span>
              {config.isShared ? <Badge variant="blue">Shared</Badge> : <Badge variant="muted">Private</Badge>}
            </div>
            <textarea
              readOnly
              value={JSON.stringify(config.payload, null, 2)}
              className="h-[55vh] w-full rounded-md border border-border bg-black/30 p-3 font-mono text-xs text-gray-200 outline-none"
              spellCheck={false}
            />
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-6xl max-h-[90vh] overflow-hidden border-white/10 bg-[#0d1117]/95 backdrop-blur-xl sm:rounded-2xl zt-dialog-content">
          <DialogHeader>
            <DialogTitle className="text-white">Edit Config</DialogTitle>
            <DialogDescription>Update using the same builder flow as creating a new config.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 overflow-hidden lg:grid-cols-[1.2fr_1fr]">
            <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Config name" />
              <Input value={editDescription} onChange={(e) => setEditDescription(e.target.value)} placeholder="Description (optional)" />
              <div className="rounded-md border border-border p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs text-muted-foreground">Builder</label>
                  <span className="rounded border border-primary/30 bg-primary/10 px-2 py-1 text-[10px] text-primary">
                    Lifetime Plus
                  </span>
                </div>
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">Command Actions (select and order)</p>
                  <div className="max-h-[30vh] space-y-2 overflow-y-auto pr-1">
                    {COMMAND_GROUPS.map((group) => (
                      <div key={group.title} className="rounded border border-border p-2">
                        <p className="mb-1 text-[11px] text-gray-500">{group.title}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {group.commands.map((cmd) => {
                            const active = editSelectedCommands.includes(cmd);
                            return (
                              <button
                                key={cmd}
                                type="button"
                                onClick={() => toggleEditCommand(cmd)}
                                className={`rounded border px-2 py-1 text-[10px] font-mono transition-colors ${
                                  active
                                    ? "border-primary/50 bg-primary/15 text-primary"
                                    : "border-white/10 text-gray-400 hover:text-gray-200"
                                }`}
                              >
                                {cmd}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="rounded border border-border p-2">
                    <p className="mb-1 text-[11px] text-gray-500">Execution Order</p>
                    {editSelectedCommands.length === 0 ? (
                      <p className="text-[11px] text-gray-600">Select commands above to build order.</p>
                    ) : (
                      <div className="max-h-[20vh] space-y-1 overflow-y-auto pr-1">
                        {editSelectedCommands.map((cmd, idx) => (
                          <div key={cmd} className="flex items-center gap-2 rounded bg-black/20 px-2 py-1.5">
                            <span className="w-5 text-center text-[10px] text-gray-500">{idx + 1}</span>
                            <code className="flex-1 text-[10px] text-gray-300">{cmd}</code>
                            <button type="button" onClick={() => moveEditCommand(idx, -1)} className="rounded border border-white/10 p-1 text-gray-400 hover:text-gray-200">
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button type="button" onClick={() => moveEditCommand(idx, 1)} className="rounded border border-white/10 p-1 text-gray-400 hover:text-gray-200">
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <Button
                type="button"
                onClick={saveEdit}
                disabled={loading !== null || editName.trim().length < 2}
                className="w-full"
              >
                Save Changes
              </Button>
            </div>
            <div className="rounded-md border border-border p-3 overflow-hidden">
              <div className="mb-2 flex items-center justify-between">
                <label className="text-xs text-muted-foreground">Payload JSON Preview</label>
              </div>
              <textarea
                readOnly
                value={editPayloadText}
                className="h-[70vh] w-full rounded-md border border-border bg-black/30 p-3 font-mono text-xs text-gray-200 outline-none"
                spellCheck={false}
              />
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
