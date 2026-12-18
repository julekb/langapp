import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	// Google OAuth client ID. Optional so the app builds without it; sign-in then says it is not configured.
	PUBLIC_GOOGLE_CLIENT_ID: {
		public: true,
		static: true,
		description: 'Google OAuth client ID (not a secret)',
		schema: (value) => value?.trim() || undefined
	}
});
