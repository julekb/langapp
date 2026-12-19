/** The small part of the Google Identity Services token model that we use. */
export interface GisTokenResponse {
	access_token?: string;
	expires_in?: string | number;
	/** Space-separated scopes the token covers. */
	scope?: string;
	error?: string;
	error_description?: string;
}

export interface GisTokenClient {
	requestAccessToken(overrides?: { prompt?: string; login_hint?: string }): void;
}

export interface GisTokenClientConfig {
	client_id: string;
	scope: string;
	prompt?: string;
	/** Keep scopes the user already granted (incremental consent). */
	include_granted_scopes?: boolean;
	callback: (response: GisTokenResponse) => void;
	error_callback?: (error: { type: string; message?: string }) => void;
}

export interface GisApi {
	accounts: {
		oauth2: {
			initTokenClient(config: GisTokenClientConfig): GisTokenClient;
			revoke(token: string, done?: () => void): void;
		};
	};
}
