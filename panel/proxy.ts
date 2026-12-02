// middleware.ts — Next.js route guard
// Protects /dashboard and /admin routes before any page code runs.
// Auth check uses next-auth JWT — no DB hit, pure crypto verify.

import { auth } from "@/lib/auth";
import { NextResponse } from "next/server";

export default auth((req) => {
  const session = req.auth;
  const { pathname } = req.nextUrl;

  // ── Dashboard: authenticated users only ────────────────────────────────────
  if (pathname.startsWith("/dashboard")) {
    if (!session?.user) {
      return NextResponse.redirect(new URL("/login", req.url));
    }
  }

  // ── Admin panel: ADMIN role only ───────────────────────────────────────────
  if (pathname.startsWith("/admin")) {
    if (!session?.user) {
      return NextResponse.redirect(new URL("/login", req.url));
    }
    if (session.user.role !== "ADMIN") {
      // Authenticated but not admin → drop to user dashboard
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/admin/:path*",
  ],
};
