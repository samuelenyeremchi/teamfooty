import { defineConfig } from "vitest/config"
import { fileURLToPath } from "node:url"
import path from "node:path"

// Vitest config for pure-function unit tests.
// Keep the glob tight to `src/**/*.spec.ts` so we don't accidentally pick
// up Next.js integration files or Hardhat artifacts. `@/*` matches the
// tsconfig path alias so tests can import the same way app code does.

const projectRoot = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(projectRoot, "./src"),
    },
  },
  test: {
    include: ["src/**/*.spec.ts"],
    environment: "node",
    // Unit tests are cheap — keep logs off unless debugging.
    silent: false,
    // Each spec is hot. Thread pool gives us parallelism without the
    // overhead of full child processes.
    pool: "threads",
  },
})
