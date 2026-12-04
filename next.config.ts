import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Server-only packages that must not be bundled by Turbopack.
  serverExternalPackages: ["postgres", "nodemailer"],
  experimental: {
    // Receipts and payout proofs up to 10 MB (src/expenses/store.ts), plus the form around them.
    serverActions: { bodySizeLimit: "12mb" },
    proxyClientMaxBodySize: "12mb",
  },
};

export default nextConfig;
