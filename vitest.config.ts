import { defineConfig } from "vitest/config";

export default defineConfig({ test: { include: ["packages/*/test/**/*.test.{ts,tsx}", "tests/integration/**/*.test.ts"], setupFiles: ["./vitest.setup.ts"], restoreMocks: true } });
