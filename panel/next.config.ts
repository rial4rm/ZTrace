import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin workspace root to avoid Turbopack's multi-lockfile detection warning
  turbopack: {
    root: __dirname,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.discordapp.com",
        pathname: "/avatars/**",
      },
    ],
  },
  // Keep heavy server-only packages as Node externals.
  // Turbopack won't bundle these — they're required() at runtime.
  // This dramatically reduces first-compile time and memory usage.
  serverExternalPackages: [
    "@prisma/client",
    "@upstash/redis",
    "@upstash/ratelimit",
    "jose",
  ],
};

export default nextConfig;
