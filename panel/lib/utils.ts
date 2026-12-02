import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Format a Date as a human-readable absolute string */
export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day:   "numeric",
    year:  "numeric",
  });
}

/** Format a Date as a relative time string ("2h ago", "just now", etc.) */
export function formatRelative(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d    = typeof date === "string" ? new Date(date) : date;
  const diff = (Date.now() - d.getTime()) / 1000; // seconds

  if (diff <  60)  return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return formatDate(d);
}

/** Strip dangerous HTML/control chars from client-supplied output before storing */
export function sanitizeOutput(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "") // strip control chars
    .replace(/<[^>]*>/g, "")                             // strip HTML tags
    .slice(0, 8192);                                     // hard cap
}
