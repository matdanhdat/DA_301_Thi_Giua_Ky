import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/**": ["./data_de03/**/*"],
  },
};

export default nextConfig;
