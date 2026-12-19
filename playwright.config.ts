import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'e2e',
	webServer: {
		command: 'VITE_E2E=1 npm run build && npm run preview -- --port 4173',
		port: 4173,
		reuseExistingServer: !process.env.CI
	},
	use: {
		baseURL: 'http://localhost:4173',
		// Optional: use an already-installed Chromium.
		launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined }
	}
});
