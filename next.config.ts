import type { NextConfig } from "next";

/** `opennextjs-cloudflare build` runs `next build` with this set; plain `next build` does not. */
const cloudflare = process.env.NEXT_PRIVATE_STANDALONE === "true";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // PGlite ships WASM and node-postgres has optional native bits: load them from node_modules at runtime.
  // The Worker build never loads PGlite, so it is not listed (or traced) there.
  serverExternalPackages: cloudflare ? ["pg"] : ["@electric-sql/pglite", "pg"],
  // Inlined at build time so the Worker build picks the Hyperdrive path in `src/server/db/client.ts`.
  env: { GLOWDESK_TARGET: cloudflare ? "cloudflare" : "node" },
  webpack(config, { webpack, isServer }) {
    if (cloudflare && isServer) {
      // Keep PGlite and its WASM out of the Worker bundle.
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(/^\.\/pglite$/, (resource: { request: string }) => {
          resource.request = "./pglite.stub";
        }),
      );
      config.resolve.alias = { ...config.resolve.alias, "@electric-sql/pglite": false };
    }
    return config;
  },
};

export default nextConfig;
