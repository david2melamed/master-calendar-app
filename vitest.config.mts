import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Tests run as if on a UTC server (like Vercel) to catch timezone bugs.
    env: { TZ: "UTC" },
    // Several files each start an in-memory Postgres in parallel; the first query can be slow.
    testTimeout: 20_000,
    alias: { "server-only": new URL("./tests/stubs/server-only.ts", import.meta.url).pathname },
  },
});
