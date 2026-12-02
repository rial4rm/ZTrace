import NextAuth from "next-auth";
import Discord from "next-auth/providers/discord";
import { db } from "@/lib/db";
import type { Role } from "@prisma/client";

function isEdgeRuntime() {
  return process.env.NEXT_RUNTIME === "edge";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  // Required behind reverse proxies / custom hosts (Caddy/Cloudflare) so
  // Auth.js accepts the incoming Host header in production.
  trustHost: true,
  providers: [
    Discord({
      clientId: process.env.DISCORD_CLIENT_ID!,
      clientSecret: process.env.DISCORD_CLIENT_SECRET!,
    }),
  ],
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "discord" || !profile) return false;

      const discordProfile = profile as {
        id: string;
        username: string;
        global_name?: string;
        avatar?: string;
      };

      const displayName =
        discordProfile.global_name ?? discordProfile.username;
      const avatarUrl = discordProfile.avatar
        ? `https://cdn.discordapp.com/avatars/${discordProfile.id}/${discordProfile.avatar}.png`
        : null;

      await db.user.upsert({
        where: { discordId: discordProfile.id },
        update: { username: displayName, avatar: avatarUrl },
        create: {
          discordId: discordProfile.id,
          username: displayName,
          avatar: avatarUrl,
          role: "USER",
        },
      });

      return true;
    },

    async jwt({ token, account, profile }) {
      // Middleware runs on Edge; Prisma cannot execute there with current setup.
      // Keep existing token claims on Edge and refresh from DB only on Node runtime.
      if (isEdgeRuntime()) {
        if (account?.provider === "discord" && profile && !token.discordId) {
          token.discordId = (profile as { id: string }).id;
        }
        return token;
      }

      // Always refresh role/identity from DB so permission changes apply
      // without forcing users to re-login.
      let dbUser:
        | { id: string; role: Role; discordId: string }
        | null = null;

      if (typeof token.userId === "string" && token.userId.length > 0) {
        dbUser = await db.user.findUnique({
          where: { id: token.userId },
          select: { id: true, role: true, discordId: true },
        });
      }

      // First login / migration fallback when token.userId is not set yet.
      if (!dbUser) {
        const discordIdFromProfile =
          account?.provider === "discord" && profile
            ? (profile as { id: string }).id
            : undefined;
        const discordId = discordIdFromProfile ?? token.discordId;
        if (discordId) {
          dbUser = await db.user.findUnique({
            where: { discordId },
            select: { id: true, role: true, discordId: true },
          });
        }
      }

      if (dbUser) {
        token.userId = dbUser.id;
        token.role = dbUser.role;
        token.discordId = dbUser.discordId;
      }

      return token;
    },

    async session({ session, token }) {
      // Expose our custom fields on the session object
      session.user.id = token.userId as string;
      session.user.role = token.role as Role;
      session.user.discordId = token.discordId as string;
      return session;
    },
  },
});
