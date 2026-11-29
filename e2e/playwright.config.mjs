import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  outputDir: "/tmp/pw-mask-results",
  timeout: 120000,
  workers: 1,
  retries: 0,
  reporter: "line",
  use: {
    baseURL: process.env.BASE_URL || "http://127.0.0.1:4173",
    viewport: { width: 390, height: 844 },
    screenshot: "off",
    trace: "off",
    video: "off",
  },
});
