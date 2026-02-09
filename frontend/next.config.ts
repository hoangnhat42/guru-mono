import type { NextConfig } from "next";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_API_URL || "http://localhost:9933";

const nextConfig: NextConfig = {
  devIndicators: false,
  async rewrites() {
    return [
      {
        source: "/api/backend/:path*",
        destination: `${BACKEND_URL}/:path*`,
      },
      {
        // Preview assets: the iframe's rewritten /_next/ paths resolve here
        source: "/containers/:path*",
        destination: `${BACKEND_URL}/containers/:path*`,
      },
    ];
  },
};

export default nextConfig;
