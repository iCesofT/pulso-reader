import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Router/schema test files share one Postgres database (even though it's
    // now a dedicated _test database, not the dev one) — running them as
    // parallel worker processes causes true concurrency races between each
    // other's inserts/deletes. Force sequential execution.
    fileParallelism: false,
    setupFiles: ["./vitest.setup.ts"],
  },
});
