import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // PGlite (local dev database) ships WASM; keep it and the Postgres driver out of the bundle.
  serverExternalPackages: ['@electric-sql/pglite', 'postgres'],
};

export default nextConfig;
