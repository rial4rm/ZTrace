import { auth } from "@/lib/auth";

export interface AdminAuthResult {
  session: { userId: string; role: string };
  error?: never;
}
export interface AdminAuthError {
  session?: never;
  error: Response;
}

export async function requireAdmin(): Promise<AdminAuthResult | AdminAuthError> {
  const session = await auth();

  if (!session?.user) {
    return {
      error: Response.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  if (session.user.role !== "ADMIN") {
    return {
      error: Response.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  return {
    session: {
      userId: session.user.id,
      role:   session.user.role,
    },
  };
}
