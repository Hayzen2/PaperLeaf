import { defineConfig } from '@playwright/test'

// Set another port when a different program uses 4173, because a running server is reused.
const port = Number(process.env.PLAYWRIGHT_PORT ?? 4173)
const origin = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: origin,
    // `INK_RENDERER=webgl` turns the experimental renderer on for every page of every test. Without
    // `--headed` there is no graphics card, and most tests would draw with Canvas 2D after all.
    ...(process.env.INK_RENDERER === 'webgl' && {
      storageState: {
        cookies: [],
        origins: [
          {
            origin,
            localStorage: [{ name: 'paperleaf.experimental.inkRenderer', value: 'webgl' }],
          },
        ],
      },
    }),
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {},
  },
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: origin,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
})
