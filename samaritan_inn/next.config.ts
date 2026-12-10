import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image (see Dockerfile).
  output: "standalone",
  // The end-to-end tests (e2e/) build into their own folder so they can run
  // beside `pnpm dev` without the two servers overwriting each other's files.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // ponytail: main has 21 pre-existing lint errors that fail `next build`; lint
  // runs separately via `pnpm lint`. Drop this once that is clean.
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
