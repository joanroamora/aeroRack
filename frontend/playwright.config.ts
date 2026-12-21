import { defineConfig } from "@playwright/test"
export default defineConfig({
  testDir: "./e2e",
  outputDir: "../.tmp/playwright-results",
  workers: 1,
  use: {
    baseURL: "http://localhost:3030",
    channel: "chrome",
    screenshot: "only-on-failure",
    viewport: { width: 1366, height: 850 },
  },
  webServer: [
    {
      command:
        process.platform === "win32"
          ? "..\\.venv\\Scripts\\python.exe -m uvicorn backend.main:app --app-dir .."
          : "../.venv/bin/python -m uvicorn backend.main:app --app-dir ..",
      url: "http://127.0.0.1:8000/health",
      reuseExistingServer: true,
    },
    { command: "npm run dev", url: "http://localhost:3030", reuseExistingServer: true },
  ],
})
