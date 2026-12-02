import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // Point the app's DB module at the local test database. dotenv never
    // overrides variables that are already set, so prod is unreachable here.
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "" },
    // Integration tests share one database; run files one at a time.
    fileParallelism: false,
  },
});
