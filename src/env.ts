import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	// Google OAuth client ID. Optional so the app builds without it; sign-in then says it is not configured.
	PUBLIC_GOOGLE_CLIENT_ID: {
		public: true,
		static: true,
		description: 'Google OAuth client ID (not a secret)',
		schema: (value) => value?.trim() || undefined
	},
	// Google Picker (folder chooser) needs an API key and the Cloud project number.
	PUBLIC_GOOGLE_API_KEY: {
		public: true,
		static: true,
		description: 'Google API key for the Picker, restricted to the app origin (not a secret)',
		schema: (value) => value?.trim() || undefined
	},
	PUBLIC_GOOGLE_APP_ID: {
		public: true,
		static: true,
		description: 'Google Cloud project number, used by the Picker',
		schema: (value) => value?.trim() || undefined
	}
});
