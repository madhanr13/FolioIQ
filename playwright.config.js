import { defineConfig } from "@playwright/test";
const baseURL = "http://localhost:5187";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.js",
  use: { baseURL, viewport: { width: 1440, height: 1080 } },
  workers: 1,
  timeout: 45000,
  webServer: [
    {
      command: "node server/server.js",
      url: "http://localhost:4017/health",
      env: {
        APP_ORIGIN: baseURL,
        PORT: "4017",
        MONGODB_URI: "mongodb://127.0.0.1:27017/folioiq_browser_test",
        JWT_SECRET: crypto.randomUUID(),
        REGISTRATION: "true",
        NODE_ENV: "test",
        UPSTOX_ANALYTICS_TOKEN: "",
      },
    },
    {
      command: "npx vite preview client --port 5187 --strictPort",
      url: baseURL,
      env: { API_PORT: "4017" },
    },
  ],
});
