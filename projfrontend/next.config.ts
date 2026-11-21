import type { NextConfig } from "next";
const config: NextConfig = {
  distDir: process.env.FOLIO_TEST_BUILD === "true" ? ".next-test" : ".next",
  devIndicators: false,
  experimental: { cpus: 2 },
  async rewrites() { return [{ source: "/favicon.ico", destination: "/favicon.svg" }, { source: "/api/:path*", destination: `${process.env.API_ORIGIN ?? "http://127.0.0.1:4000"}/api/:path*` }]; },
};
export default config;
