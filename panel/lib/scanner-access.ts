import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

export interface ScannerAccessOk {
  session: { userId: string; role: string };
  error?: never;
}
export interface ScannerAccessErr {
  session?: never;
  error: Response;
}

// Allows ADMIN or any USER who owns at least one license
export async function requireScannerAccess(): Promise<ScannerAccessOk | ScannerAccessErr> {
  const session = await auth();
  if (!session?.user) return { error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  if (session.user.role === "ADMIN") return { session: { userId: session.user.id, role: session.user.role } };

  const hasLicense = await db.license.findFirst({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (!hasLicense) return { error: Response.json({ error: "Forbidden" }, { status: 403 }) };

  return { session: { userId: session.user.id, role: session.user.role } };
}

