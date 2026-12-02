import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

export interface ConfigAccess {
  userId: string;
  role: string;
}

export async function requireConfigAccess(): Promise<{ access?: ConfigAccess; error?: Response }> {
  const session = await auth();
  if (!session?.user) {
    return { error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  if (session.user.role === "ADMIN") {
    return { access: { userId: session.user.id, role: session.user.role } };
  }

  const license = await db.license.findFirst({
    where: {
      userId: session.user.id,
      status: "ACTIVE",
      plan: "LIFETIME_PLUS" as never,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    select: { id: true },
  });

  if (!license) {
    return { error: Response.json({ error: "Lifetime Plus required" }, { status: 403 }) };
  }

  return { access: { userId: session.user.id, role: session.user.role } };
}
