import { defineConfig } from "@playwright/test";

const port = 4417;
export default defineConfig({
  testDir: "tests/e2e", workers: 1, timeout: 20_000, forbidOnly: Boolean(process.env.CI),
  use: { channel: "chrome", baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  webServer: [
    { command: "node examples/demo/server.ts", url: `http://localhost:${port}/healthz`, env: { PORT: String(port) } },
    { command: "node examples/demo/server.ts", url: "http://localhost:4419/healthz", env: { PORT: "4419", DEMO_UI: "custom" } },
  ],
});
