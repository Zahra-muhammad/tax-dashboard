import type { NextConfig } from "next";

// Nothing in this app is public: keep it out of search engines and frames.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

// read from disk by lib/proposals/document/assets.ts (never the reference/ folder)
const PROPOSAL_DESIGN_FILES = ["./proposal-template/assets/**/*.{png,jpg}", "./proposal-template/fonts/*.ttf"];

const nextConfig: NextConfig = {
  // Cache Components is OFF on purpose: every page here shows the logged-in
  // person's live data, so pages are always rendered fresh on the server.
  poweredByHeader: false,
  // The build's type check uses tsconfig.next.json: the calculator engine is copied
  // unchanged and was written without noUncheckedIndexedAccess. The strict check
  // of the app runs in `npm run typecheck`.
  typescript: { tsconfigPath: "tsconfig.next.json" },
  // Preview mode (dev only) runs the real migrations in PGlite; load it with
  // plain Node instead of bundling its WebAssembly files.
  // pptxgenjs looks for Node's own modules at run time: load it with plain Node too.
  serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector", "pptxgenjs"],
  outputFileTracingIncludes: {
    // the assistant reads its guide from these files until they are indexed
    "/*": ["./docs/assistant-guide/*.md", "./GO_LIVE_CHECKLIST.md"],
    // the approved proposal design is built on the server from these pictures and fonts:
    // the two downloads, and "Send to client" (a server action of the proposal page)
    "/api/proposals/\\[id\\]/{pdf,pptx}": PROPOSAL_DESIGN_FILES,
    "/proposals/\\[id\\]": PROPOSAL_DESIGN_FILES,
  },
  experimental: {
    // Excel imports are read on the server (documents go straight to storage instead)
    serverActions: { bodySizeLimit: "4mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
