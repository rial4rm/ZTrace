"use client";

import { useState, useRef } from "react";
import { KeyRound, Loader2, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function RedeemKeyForm() {
  const [value, setValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-format as the user types: insert dashes at positions 4, 9, 14
  function handleChange(raw: string) {
    // Strip everything except alphanumerics, uppercase
    const clean = raw.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 16);
    // Insert dashes
    const parts = [clean.slice(0, 4), clean.slice(4, 8), clean.slice(8, 12), clean.slice(12, 16)];
    setValue(parts.filter(Boolean).join("-"));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (value.length !== 19) {
      toast.error("Enter a complete key (XXXX-XXXX-XXXX-XXXX)");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: value }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Redemption failed");
        return;
      }
      setDone(true);
      toast.success("License activated! Refreshing…");
      setTimeout(() => window.location.reload(), 1200);
    } catch {
      toast.error("Network error — try again");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <CheckCircle2 className="w-10 h-10 text-emerald-500" />
        <p className="text-sm font-medium text-foreground">License activated!</p>
        <p className="text-xs text-muted-foreground">Reloading your dashboard…</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="relative">
        <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <Input
          ref={inputRef}
          className="pl-9 font-mono tracking-widest text-sm uppercase placeholder:normal-case placeholder:tracking-normal"
          placeholder="XXXX-XXXX-XXXX-XXXX"
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          maxLength={19}
          autoComplete="off"
          spellCheck={false}
          disabled={loading}
        />
      </div>
      <Button
        type="submit"
        className="w-full"
        disabled={loading || value.length !== 19}
      >
        {loading ? (
          <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Activating…</>
        ) : (
          "Activate License"
        )}
      </Button>
    </form>
  );
}
