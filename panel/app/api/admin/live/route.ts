import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Snapshot = {
  commands: Array<{
    id: string;
    type: string;
    status: string;
    output: string | null;
    queuedAt: Date;
    executingAt: Date | null;
    completedAt: Date | null;
    queuedBy: string | null;
  }>;
  scans: Array<{
    id: string;
    licenseId: string;
    type: string;
    summary: string | null;
    countsJson: unknown;
    startedAt: Date;
    completedAt: Date | null;
  }>;
};

async function loadSnapshot(licenseId?: string): Promise<Snapshot> {
  const [commands, scans] = await Promise.all([
    db.command.findMany({
      where: licenseId ? { licenseId } : undefined,
      select: {
        id: true,
        type: true,
        status: true,
        output: true,
        queuedAt: true,
        executingAt: true,
        completedAt: true,
        queuedBy: true,
      },
      orderBy: { queuedAt: "desc" },
      take: 30,
    }),
    db.scan.findMany({
      where: licenseId ? { licenseId } : undefined,
      select: {
        id: true,
        licenseId: true,
        type: true,
        summary: true,
        countsJson: true,
        startedAt: true,
        completedAt: true,
      },
      orderBy: { startedAt: "desc" },
      take: 12,
    }),
  ]);

  return { commands, scans };
}

function signatureOf(snapshot: Snapshot): string {
  const commandSig = snapshot.commands
    .map((c) => `${c.id}:${c.status}:${c.completedAt?.toISOString() ?? "-"}:${c.output ?? ""}`)
    .join("|");
  const scanSig = snapshot.scans
    .map((s) => `${s.id}:${s.completedAt?.toISOString() ?? "-"}:${s.summary ?? ""}`)
    .join("|");
  return `${commandSig}||${scanSig}`;
}

export async function GET(request: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;

  const { searchParams } = new URL(request.url);
  const licenseId = searchParams.get("licenseId") ?? undefined;

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let previousSig = "";

      const emit = (event: string, payload: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\n`));
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(pollTimer);
        clearInterval(pingTimer);
        controller.close();
      };

      const sendSnapshotIfChanged = async (force = false) => {
        try {
          const snapshot = await loadSnapshot(licenseId);
          const sig = signatureOf(snapshot);
          if (force || sig !== previousSig) {
            previousSig = sig;
            emit("snapshot", snapshot);
          }
        } catch {
          emit("error", { message: "snapshot_failed" });
        }
      };

      await sendSnapshotIfChanged(true);

      const pollTimer = setInterval(() => {
        void sendSnapshotIfChanged(false);
      }, 3000);

      const pingTimer = setInterval(() => {
        emit("ping", { t: Date.now() });
      }, 15000);

      request.signal.addEventListener("abort", close);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}