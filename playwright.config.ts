import process from 'node:process';
import { defineConfig } from '@playwright/test';

export default defineConfig({
	webServer: { command: 'npm run build && npm run preview', port: 4173 },
	testDir: 'e2e',
	testMatch: '**/*.e2e.{ts,js}',
	use: {
		baseURL: 'http://localhost:4173',
		// Optional: use an existing Chromium instead of the one from `playwright install`.
		launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined }
	}
});
