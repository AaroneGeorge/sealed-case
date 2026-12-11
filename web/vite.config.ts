import { defineConfig } from "vite";

// Relative base: the build works when served from any path (a sub-folder, IPFS, a static host).
export default defineConfig({
  base: "./",
  build: { target: "es2022", chunkSizeWarningLimit: 4096 },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
} as Parameters<typeof defineConfig>[0]);
