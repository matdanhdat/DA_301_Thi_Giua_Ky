import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/health": ["./data_de03/**/*"],
  },
};

export default nextConfig;
