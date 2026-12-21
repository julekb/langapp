import { defineConfig } from '@playwright/test';

// Set E2E_PORT to run several checkouts at the same time.
const port = Number(process.env.E2E_PORT) || 4173;

export default defineConfig({
	testDir: 'e2e',
	webServer: {
		command: 'VITE_E2E=1 npm run build && npm run preview -- --port ' + port,
		port,
		reuseExistingServer: !process.env.CI
	},
	use: {
		baseURL: `http://localhost:${port}`,
		// Optional: use an already-installed Chromium.
		launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined }
	}
});
