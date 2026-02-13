import type { NextConfig } from "next";

const BACKEND_INTERNAL_URL =
  process.env.BACKEND_INTERNAL_URL || "http://localhost:9933";

const nextConfig: NextConfig = {
  devIndicators: false,
  async rewrites() {
    return [
      {
        source: "/api/backend/:path*",
        destination: `${BACKEND_INTERNAL_URL}/:path*`,
      },
      {
        source: "/containers/:path*",
        destination: `${BACKEND_INTERNAL_URL}/containers/:path*`,
      },
    ];
  },
};

export default nextConfig;
