const lastSeenByLicense = new Map<string, number>();

export function markClientHeartbeat(licenseId: string): void {
  if (!licenseId) return;
  lastSeenByLicense.set(licenseId, Date.now());
}

export function isClientOnline(licenseId: string, windowMs: number): boolean {
  if (!licenseId) return false;
  const ts = lastSeenByLicense.get(licenseId);
  if (!ts) return false;

  const now = Date.now();
  const online = now - ts <= windowMs;
  if (!online) {
    // Opportunistic cleanup of stale entries.
    lastSeenByLicense.delete(licenseId);
  }
  return online;
}

