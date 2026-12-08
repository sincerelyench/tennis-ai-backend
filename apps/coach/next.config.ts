import type { NextConfig } from "next";

/**
 * Separate Coach site — basePath /coach so nginx can proxy without colliding
 * with yqchen.blog/tennis. Set COACH_BASE_PATH="" for a dedicated subdomain.
 */
const basePath = (process.env.COACH_BASE_PATH ?? "/coach").replace(/\/$/, "") || "";

const nextConfig: NextConfig = {
  basePath: basePath || undefined,
  poweredByHeader: false,
  output: "standalone",
};

export default nextConfig;
