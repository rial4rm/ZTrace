"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2, FileJson, ArrowUp, ArrowDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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

const STARTER_ORDER = ["CLEAN_TEMP", "CLEAN_BROWSER_CACHE", "CLEAN_REGISTRY", "CLEAN_MEMORY"];

export function NewConfigDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isShared, setIsShared] = useState(false);
  const [selectedCommands, setSelectedCommands] = useState<string[]>(STARTER_ORDER);

  const generatedPayload = useMemo(
    () => ({
      version: 1,
      tier: "LIFETIME_PLUS",
      entitlements: {
        memory_cleaning: true,
        raw_wipe: false,
        advanced_modules: true,
        priority_queue: true,
      },
      actions: selectedCommands.map((type, index) => ({
        order: index + 1,
        type,
      })),
    }),
    [selectedCommands]
  );

  const generatedJson = useMemo(() => JSON.stringify(generatedPayload, null, 2), [generatedPayload]);

  function toggleCommand(command: string) {
    setSelectedCommands((prev) => {
      if (prev.includes(command)) return prev.filter((c) => c !== command);
      return [...prev, command];
    });
  }

  function moveCommand(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= selectedCommands.length) return;
    setSelectedCommands((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function createConfig() {
    setLoading(true);
    try {
      const res = await fetch("/api/configs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description: description || null,
          isShared,
          payload: generatedPayload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Failed to create config");
        return;
      }
      toast.success("Config created");
      setOpen(false);
      setName("");
      setDescription("");
      setIsShared(false);
      setSelectedCommands(STARTER_ORDER);
      router.refresh();
    } catch {
      toast.error("Network error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-2 min-w-[138px] btn-primary-soft">
          <Plus className="h-4 w-4" /> Create Config
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-6xl max-h-[90vh] overflow-hidden border-white/10 bg-[#0d1117]/95 backdrop-blur-xl sm:rounded-2xl zt-dialog-content">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-white">
            <FileJson className="h-4 w-4 text-primary" />
            Create Payload Config
          </DialogTitle>
          <DialogDescription>
            Lifetime Plus only: pick actions, arrange order, and create your config.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 overflow-hidden lg:grid-cols-[1.2fr_1fr]">
          <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Config name (e.g. Lifetime Plus Default)"
            />
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description (optional)"
            />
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
                          const active = selectedCommands.includes(cmd);
                          return (
                            <button
                              key={cmd}
                              type="button"
                              onClick={() => toggleCommand(cmd)}
                              className={`rounded border px-2 py-1 text-[10px] font-mono transition-colors ${
                                active
                                  ? "border-primary/50 bg-primary/15 text-primary"
                                  : "border-white/10 text-gray-400 hover:text-gray-200 hover:bg-white/[0.03]"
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
                  {selectedCommands.length === 0 ? (
                    <p className="text-[11px] text-gray-600">Select commands above to build order.</p>
                  ) : (
                    <div className="max-h-[20vh] space-y-1 overflow-y-auto pr-1">
                      {selectedCommands.map((cmd, idx) => (
                        <div key={cmd} className="flex items-center gap-2 rounded bg-black/20 px-2 py-1.5">
                          <span className="w-5 text-center text-[10px] text-gray-500">{idx + 1}</span>
                          <code className="flex-1 text-[10px] text-gray-300">{cmd}</code>
                          <button type="button" onClick={() => moveCommand(idx, -1)} className="rounded border border-white/10 p-1 text-gray-400 hover:text-gray-200">
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button type="button" onClick={() => moveCommand(idx, 1)} className="rounded border border-white/10 p-1 text-gray-400 hover:text-gray-200">
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 space-y-2 border-t border-white/10 bg-[#0d1117]/95 pt-2">
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                <p className="text-sm text-foreground">Share with other users</p>
                <Switch checked={isShared} onCheckedChange={setIsShared} />
              </div>

              <Button onClick={createConfig} disabled={loading || name.trim().length < 2} className="w-full">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create Payload"}
              </Button>
            </div>
          </div>

          <div className="rounded-md border border-border p-3 overflow-hidden">
            <div className="mb-2 flex items-center justify-between">
              <label className="text-xs text-muted-foreground">Payload JSON Preview</label>
            </div>
            <textarea
              value={generatedJson}
              readOnly
              className="h-[70vh] w-full rounded-md border border-border bg-black/30 p-3 font-mono text-xs text-gray-200 outline-none"
              spellCheck={false}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
