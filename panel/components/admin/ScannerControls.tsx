'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, Clock3, Loader2, Play } from 'lucide-react';
import { SimpleSelect } from '@/components/ui/simple-select';
import { cn } from '@/lib/utils';

type LicenseOpt = {
  id: string;
  key: string;
  status?: string;
  plan?: string;
  user?: { username?: string | null } | null;
};

type ScanStage = 'idle' | 'queued' | 'dispatched';

export default function ScannerControls({
  licenses,
  isAdmin,
  initialLicenseId,
  iconOnly = false,
}: {
  licenses: LicenseOpt[];
  isAdmin: boolean;
  initialLicenseId?: string;
  iconOnly?: boolean;
}) {
  const initial =
    (initialLicenseId && licenses.find((l) => l.id === initialLicenseId)?.id) ??
    licenses[0]?.id ??
    '';

  const [licenseId, setLicenseId] = useState<string>(initial);
  const [loading, setLoading] = useState<string | null>(null);
  const [scanStage, setScanStage] = useState<ScanStage>('idle');
  const [lastQueuedAt, setLastQueuedAt] = useState<Date | null>(null);

  async function queue(type: string, payload?: unknown) {
    if (!licenseId) {
      toast.error('Select a license');
      return;
    }

    setScanStage('queued');
    setLastQueuedAt(new Date());
    setLoading(type);

    try {
      const url = isAdmin ? '/api/admin/commands' : '/api/dashboard/commands';
      let res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseId, type, ...(payload ? { payload } : {}) }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setScanStage('idle');
        toast.error(data?.error || `Failed to queue ${type}`);
        return;
      }

      setScanStage('dispatched');
      window.setTimeout(() => setScanStage('idle'), 2200);
      toast.success('Scan queued', { description: 'Scanner pickup expected within 10s' });
    } catch {
      setScanStage('idle');
      toast.error('Network error');
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className='space-y-4'>
      <div className='surface-panel p-4 space-y-3'>
        <div className='flex flex-col sm:flex-row items-start sm:items-center gap-3'>
          <div className='flex items-center gap-2 w-full sm:w-auto'>
            <label className='min-w-[92px] text-xs text-gray-500'>Target Client</label>
            <SimpleSelect
              value={licenseId}
              onChange={setLicenseId}
              options={licenses.map((l) => {
                const user = l.user?.username ? ` | @${l.user?.username}` : '';
                const status = l.status ? ` - ${l.status}` : '';
                return { value: l.id, label: `${l.key}${user}${status}` };
              })}
              className='w-full sm:w-[220px]'
            />
          </div>

          <button
            disabled={!!loading}
            onClick={() => queue('SCAN_UNIFIED')}
            className={cn(
              'btn-primary-soft inline-flex items-center gap-1.5 h-9 text-sm whitespace-nowrap w-auto min-w-0 disabled:opacity-50',
              iconOnly ? 'w-9 px-0 justify-center' : 'px-4'
            )}
          >
            {loading?.includes('SCAN_') ? <Loader2 className='w-3.5 h-3.5 animate-spin' /> : <Play className='w-3.5 h-3.5' />}
            {loading?.includes('SCAN_') ? 'Queuing...' : null}
          </button>
        </div>

        <div className='rounded-lg border border-white/10 bg-white/[0.02] p-2.5'>
          <div className='flex items-center justify-between gap-2'>
            <div className='flex items-center gap-2 text-[11px] text-gray-400'>
              <Clock3 className='w-3.5 h-3.5 text-primary' />
              {lastQueuedAt ? `Last queued: ${lastQueuedAt.toLocaleTimeString()}` : 'No recent scan queued'}
            </div>
            {scanStage === 'dispatched' && (
              <span className='inline-flex items-center gap-1 text-[10px] text-emerald-300'>
                <CheckCircle2 className='w-3.5 h-3.5' />
                Dispatched
              </span>
            )}
          </div>
          <div className='mt-2 flex items-center gap-1.5'>
            {[1, 2, 3].map((step) => {
              const active = (scanStage === 'queued' && step <= 1) || (scanStage === 'dispatched' && step <= 3);
              return (
                <span
                  key={step}
                  className={cn('h-1 w-6 rounded-full transition-colors', active ? 'bg-primary/70' : 'bg-white/10')}
                />
              );
            })}
          </div>
        </div>

        <div className='space-y-1'>
          <p className='text-[11px] text-muted-foreground'>
            Unified scan checks Roblox and FiveM indicators across memory, files, registry, DNS, USN and event logs.
          </p>
          <p className='text-[11px] text-muted-foreground'>Results stream back as they complete.</p>
        </div>
      </div>
    </div>
  );
}