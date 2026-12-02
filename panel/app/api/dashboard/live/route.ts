import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Snapshot = {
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

function signatureOf(snapshot: Snapshot): string {
  return snapshot.scans
    .map((s) => `${s.id}:${s.completedAt?.toISOString() ?? "-"}:${s.summary ?? ""}`)
    .join("|");
}

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const ownLicenses = await db.license.findMany({
    where: { userId: session.user.id },
    select: { id: true },
  });
  const ownLicenseIds = ownLicenses.map((l) => l.id);
  if (ownLicenseIds.length === 0) return Response.json({ error: "Forbidden" }, { status: 403 });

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
          const scans = await db.scan.findMany({
            where: { licenseId: { in: ownLicenseIds } },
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
            take: 25,
          });
          const snapshot: Snapshot = { scans };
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