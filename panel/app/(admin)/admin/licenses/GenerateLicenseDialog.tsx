"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2, Copy, Check, Calendar, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader,
  DialogTitle, DialogTrigger, DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

export function GenerateLicenseDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [generatedKeys, setGeneratedKeys] = useState<string[]>([]);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const [form, setForm] = useState({
    count: 1,
    plan: "PREMIUM" as "PREMIUM" | "LIFETIME_PLUS",
    hwidLocked: true,
    expiresAt: "",
  });

  async function handleGenerate() {
    setLoading(true);
    try {
      // datetime-local gives "2026-03-23T14:00" — no timezone.
      // Convert to full ISO string so Zod's z.string().datetime() passes.
      const body = {
        count: form.count,
        plan: form.plan,
        hwidLocked: form.hwidLocked,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
      };
      const res = await fetch("/api/admin/licenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Generation failed");
        return;
      }
      const keys = Array.isArray(data.keys) ? data.keys : [];
      const created = typeof data.created === "number" ? data.created : keys.length;
      setGeneratedKeys(keys);
      toast.success(`Generated ${created} license(s)`);
      router.refresh();
    } catch {
      toast.error("Network error");
    } finally {
      setLoading(false);
    }
  }

  async function copyKey(key: string, idx: number) {
    await navigator.clipboard.writeText(key);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  }

  function setExpiryDays(days: number) {
    const dt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    const local = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    setForm((f) => ({ ...f, expiresAt: local }));
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setGeneratedKeys([]); }}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-2">
          <Plus className="w-4 h-4" /> Generate Keys
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg border-white/10 bg-[#0d1117]/95 backdrop-blur-xl sm:rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-white">
            <Sparkles className="h-4 w-4 text-primary" />
            Generate License Keys
          </DialogTitle>
          <DialogDescription>Create one or more license keys with the selected plan and expiry.</DialogDescription>
        </DialogHeader>

        {generatedKeys.length === 0 ? (
          <div className="mt-2 space-y-4 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
            <div>
              <label className="text-xs text-muted-foreground mb-1.5 block">Count (1–100)</label>
              <Input
                type="number"
                min={1}
                max={100}
                value={form.count}
                onChange={(e) => setForm((f) => ({ ...f, count: parseInt(e.target.value) || 1 }))}
              />
            </div>

            <div>
              <label className="text-xs text-muted-foreground mb-1.5 block">Plan</label>
              <div className="flex gap-2">
                {(["PREMIUM", "LIFETIME_PLUS"] as const).map((p) => (
                  <button
                    key={p}
                    onClick={() => setForm((f) => ({ ...f, plan: p }))}
                    className={`flex-1 rounded-md border py-2 text-xs font-medium transition-colors ${
                      form.plan === p
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground hover:border-border/80"
                    }`}
                  >
                    {p === "LIFETIME_PLUS" ? "Lifetime Plus" : "Premium"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-muted-foreground">
                Expiry Date (leave empty for lifetime)
              </label>
              <div className="space-y-2">
                <div className="relative">
                  <Calendar className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="datetime-local"
                    className="pl-8"
                    min={new Date().toISOString().slice(0, 16)}
                    value={form.expiresAt}
                    onChange={(e) => setForm((f) => ({ ...f, expiresAt: e.target.value }))}
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setExpiryDays(30)}>
                    +30d
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setExpiryDays(90)}>
                    +90d
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => setForm((f) => ({ ...f, expiresAt: "" }))}>
                    Clear
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between py-2 border border-border rounded-md px-3">
              <div>
                <p className="text-sm font-medium text-foreground">HWID Lock</p>
                <p className="text-xs text-muted-foreground">
                  Bind to first machine that activates. Cannot be changed after creation.
                </p>
              </div>
              <Switch
                checked={form.hwidLocked}
                onCheckedChange={(v) => setForm((f) => ({ ...f, hwidLocked: v }))}
              />
            </div>

            <Button onClick={handleGenerate} disabled={loading} className="w-full">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Generate"}
            </Button>
          </div>
        ) : (
          <div className="mt-2 space-y-3 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
            <p className="text-sm text-muted-foreground">
              {generatedKeys.length} key(s) generated. Copy them now — they are shown in full only once here.
            </p>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {generatedKeys.map((key, idx) => (
                <div key={key} className="flex items-center gap-2">
                  <code className="flex-1 font-mono text-xs bg-muted rounded px-3 py-2 text-foreground">
                    {key}
                  </code>
                  <button
                    onClick={() => copyKey(key, idx)}
                    className="flex items-center justify-center w-8 h-8 rounded border border-border hover:border-primary/50 text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {copiedIdx === idx ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              ))}
            </div>
            <Button variant="outline" onClick={() => { setGeneratedKeys([]); setOpen(false); }} className="w-full">
              Done
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
