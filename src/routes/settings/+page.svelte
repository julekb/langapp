<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { getRepos, isMemoryOnly, type Repos } from '#lib/db/index.js';
	import {
		getChosenFolder,
		googleAuth,
		googleConfig,
		looksLikeClientId,
		googlePicker,
		isGoogleError,
		setChosenFolder,
		type AuthStatus,
		type PickedFolder
	} from '#lib/google/index.js';
	import { getSyncEngine, type SyncStatus } from '#lib/sync/index.js';
	import pkg from '../../../package.json';
	import {
		DEFAULT_SETTINGS,
		LEVELS,
		NATIVE_LANGUAGE_CODES,
		NEW_PER_DAY_MAX,
		NEW_PER_DAY_MIN,
		RETENTION_MAX,
		RETENTION_MIN,
		readSettings,
		writeSetting,
		type AppSettings,
		type Level
	} from '#lib/settings/index.js';

	const languageNames: Record<string, string> = {
		en: 'English',
		pl: 'Polish',
		de: 'German',
		fr: 'French'
	};

	let repos = $state<Repos | null>(null);
	let settings = $state<AppSettings>({ ...DEFAULT_SETTINGS });
	let memoryOnly = $state(false);
	let loaded = $state(false);
	let saveError = $state('');
	let saved = $state(false);

	let googleStatus = $state<AuthStatus>(googleAuth.status);
	let googleMessage = $state('');
	let clientIdInput = $state('');
	let apiKeyInput = $state('');
	let hasClientId = $state(false);
	let hasApiKey = $state(false);
	let configMessage = $state('');

	let folder = $state<PickedFolder | null>(null);

	let syncStatus = $state<SyncStatus>({ kind: 'idle' });
	let syncUnsubscribe: (() => void) | undefined;

	function syncNow() {
		void getSyncEngine().then((e) => e.sync());
	}

	function syncLabel(s: SyncStatus): string {
		switch (s.kind) {
			case 'idle':
				return googleStatus === 'connected' ? 'Not synced yet' : 'Connect Google to sync';
			case 'syncing':
				return 'Syncing';
			case 'synced':
				return `Synced ${new Date(s.at).toLocaleString()}`;
			case 'offline':
				return 'Offline';
			case 'needs-reconnect':
				return 'Reconnect Google to sync';
			case 'no-folder':
				return 'Choose a Drive folder to sync';
			case 'error':
				return `Sync failed: ${s.message}`;
		}
	}

	onMount(() => {
		const unsubscribe = googleAuth.onStatusChange((s) => (googleStatus = s));
		googleConfig.load().then(
			(c) => {
				clientIdInput = c.clientId;
				apiKeyInput = c.apiKey;
				hasClientId = !!c.clientId;
				hasApiKey = !!c.apiKey;
				void googleAuth.prepare();
			},
			() => {}
		);
		getChosenFolder().then(
			(f) => (folder = f),
			() => {}
		);
		getSyncEngine().then((e) => (syncUnsubscribe = e.subscribe((s) => (syncStatus = s))));
		(async () => {
			try {
				repos = await getRepos();
				settings = await readSettings(repos);
				memoryOnly = await isMemoryOnly();
			} catch (e) {
				saveError = `Could not load settings: ${e instanceof Error ? e.message : String(e)}`;
			} finally {
				loaded = true;
			}
		})();
		return () => {
			unsubscribe();
			syncUnsubscribe?.();
		};
	});

	async function save<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
		if (!repos) return;
		saveError = '';
		saved = false;
		try {
			settings[key] = await writeSetting(repos, key, value);
			saved = true;
		} catch (e) {
			saveError = `Could not save: ${e instanceof Error ? e.message : String(e)}`;
		}
	}

	async function saveGoogleConfig() {
		configMessage = '';
		const clientId = clientIdInput.trim();
		if (clientId && !looksLikeClientId(clientId)) {
			configMessage =
				'That does not look like a client ID. It ends with .apps.googleusercontent.com.';
			return;
		}
		try {
			const c = await googleConfig.save({ clientId, apiKey: apiKeyInput });
			hasClientId = !!c.clientId;
			hasApiKey = !!c.apiKey;
			configMessage = 'Saved.';
			void googleAuth.prepare();
		} catch (e) {
			configMessage = `Could not save: ${e instanceof Error ? e.message : String(e)}`;
		}
	}

	// Call connect() straight from the tap, before any await: browsers (iOS Safari
	// especially) block Google's popup otherwise.
	function connectGoogle() {
		googleMessage = '';
		if (!googleAuth.configured) {
			googleMessage = 'Paste your Google client ID in Settings';
			return;
		}
		googleAuth.connect().then(
			() => (googleMessage = 'Connected to Google.'),
			(e) => {
				googleMessage = isGoogleError(e, 'offline')
					? 'You seem to be offline. Try again when you are connected.'
					: 'Google sign-in did not finish. Try again.';
			}
		);
	}

	// Same rule: the token is cached after connecting, so this does not await
	// anything slow before the picker opens.
	function chooseFolder() {
		googleMessage = '';
		if (!googlePicker.configured) {
			googleMessage = 'Paste your Google client ID and API key in Settings';
			return;
		}
		googlePicker
			.choose()
			.then(async (picked) => {
				if (!picked) return;
				await setChosenFolder(picked);
				folder = picked;
				googleMessage = `Using folder "${picked.name}".`;
				syncNow();
			})
			.catch((e) => {
				googleMessage = isGoogleError(e, 'offline')
					? 'You seem to be offline. Try again when you are connected.'
					: 'Could not open the folder picker. Try again.';
			});
	}

	async function disconnectGoogle() {
		googleMessage = '';
		await googleAuth.disconnect();
		googleMessage = 'Disconnected from Google.';
	}

	const googleLabel: Record<AuthStatus, string> = {
		disconnected: 'Not connected',
		connected: 'Connected',
		'needs-reconnect': 'Reconnect needed'
	};

	const percent = (r: number) => `${Math.round(r * 100)}%`;
</script>

<div class="page">
	<header>
		<a class="back" href={resolve('/')}>Today</a>
		<h1 class="large-title">Settings</h1>
	</header>

	{#if saveError}
		<p class="error" role="alert">{saveError}</p>
	{:else if saved}
		<p class="secondary saved" role="status">Saved</p>
	{/if}

	<section aria-labelledby="study-heading">
		<h2 id="study-heading">Study</h2>
		<div class="rows">
			<div class="row">
				<label for="language">Language</label>
				<select
					id="language"
					disabled={!loaded}
					value={settings.language}
					onchange={(e) => save('language', e.currentTarget.value)}
				>
					<option value="es-ES">Spanish</option>
				</select>
			</div>
			<div class="row">
				<label for="native-language">My language</label>
				<select
					id="native-language"
					disabled={!loaded}
					value={settings.nativeLanguage}
					onchange={(e) => save('nativeLanguage', e.currentTarget.value)}
				>
					{#each NATIVE_LANGUAGE_CODES as code (code)}
						<option value={code}>{languageNames[code]}</option>
					{/each}
				</select>
			</div>
			<div class="row">
				<label for="level">Level</label>
				<select
					id="level"
					disabled={!loaded}
					value={settings.level}
					onchange={(e) => save('level', e.currentTarget.value as Level)}
				>
					{#each LEVELS as level (level)}
						<option value={level}>{level}</option>
					{/each}
				</select>
			</div>
			<div class="row">
				<label for="new-per-day">New cards per day</label>
				<input
					id="new-per-day"
					type="number"
					inputmode="numeric"
					min={NEW_PER_DAY_MIN}
					max={NEW_PER_DAY_MAX}
					step="1"
					disabled={!loaded}
					value={settings.newPerDay}
					onchange={(e) => save('newPerDay', e.currentTarget.valueAsNumber)}
				/>
			</div>
			<div class="row stacked">
				<div class="row-top">
					<label for="retention">Target retention</label>
					<span class="value">{percent(settings.retention)}</span>
				</div>
				<input
					id="retention"
					type="range"
					min={RETENTION_MIN}
					max={RETENTION_MAX}
					step="0.01"
					disabled={!loaded}
					value={settings.retention}
					onchange={(e) => save('retention', e.currentTarget.valueAsNumber)}
				/>
			</div>
		</div>
	</section>

	<section aria-labelledby="google-heading">
		<h2 id="google-heading">Google</h2>
		<div class="rows">
			<div class="field">
				<label for="google-client-id">Client ID</label>
				<input
					id="google-client-id"
					type="text"
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					placeholder="123456-abc.apps.googleusercontent.com"
					bind:value={clientIdInput}
				/>
			</div>
			<div class="field">
				<label for="google-api-key">Picker API key</label>
				<input
					id="google-api-key"
					type="text"
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					placeholder="AIza…"
					bind:value={apiKeyInput}
				/>
			</div>
			<div class="row">
				<button type="button" onclick={saveGoogleConfig}>Save</button>
			</div>
		</div>
		{#if configMessage}
			<p class="secondary" role="status">{configMessage}</p>
		{:else if !hasClientId}
			<p class="secondary">Paste your Google client ID to connect.</p>
		{:else if !hasApiKey}
			<p class="secondary">Add the API key to choose a Drive folder.</p>
		{/if}
		<div class="rows">
			<div class="row">
				<span>Status</span>
				<span class="value">{googleLabel[googleStatus]}</span>
			</div>
			<div class="row">
				{#if googleStatus === 'connected'}
					<button type="button" onclick={disconnectGoogle}>Disconnect</button>
				{:else}
					<button type="button" class="primary" onclick={connectGoogle}>
						{googleStatus === 'needs-reconnect' ? 'Reconnect' : 'Connect Google'}
					</button>
				{/if}
			</div>
		</div>
		{#if googleMessage}
			<p class="secondary" role="status">{googleMessage}</p>
		{/if}
		<div class="rows">
			<div class="row">
				<span>Drive folder</span>
				<span class="value" data-testid="drive-folder">{folder ? folder.name : 'Not chosen'}</span>
			</div>
			<div class="row">
				<button type="button" disabled={googleStatus !== 'connected'} onclick={chooseFolder}>
					{folder ? 'Change folder' : 'Choose folder'}
				</button>
			</div>
		</div>
		<div class="rows">
			<div class="row">
				<span>Sync</span>
				<span class="value" data-testid="sync-status" role="status">{syncLabel(syncStatus)}</span>
			</div>
			<div class="row">
				<button
					type="button"
					disabled={googleStatus !== 'connected' || !folder || syncStatus.kind === 'syncing'}
					onclick={syncNow}
				>
					Sync now
				</button>
			</div>
		</div>
	</section>

	<section aria-labelledby="data-heading">
		<h2 id="data-heading">Data</h2>
		{#if memoryOnly}
			<p class="warning" role="alert">
				This browser is not keeping your data. Changes will be lost when you close the app.
			</p>
		{/if}
		<p class="secondary">
			<a href={resolve('/settings/data')}>Import, export and restore backups</a>
		</p>
	</section>

	<section aria-labelledby="about-heading">
		<h2 id="about-heading">About</h2>
		<div class="rows">
			<div class="row">
				<span>Version</span>
				<span class="value">{pkg.version}</span>
			</div>
		</div>
	</section>
</div>

<style>
	.page {
		max-width: 480px;
		margin: 0 auto;
		padding: 16px 20px calc(var(--tabbar-height) + 24px + env(safe-area-inset-bottom));
	}
	header {
		margin-bottom: 8px;
	}
	.back {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		color: var(--text-secondary);
		text-decoration: none;
	}
	h2 {
		font-size: 13px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.02em;
		color: var(--text-secondary);
		margin: 28px 0 8px;
	}
	.rows {
		border-top: 1px solid var(--divider);
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 64px;
		border-bottom: 1px solid var(--divider);
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 12px 0;
		border-bottom: 1px solid var(--divider);
	}
	.field input {
		font: inherit;
		min-height: 44px;
		width: 100%;
		box-sizing: border-box;
		color: var(--text);
	}
	.row.stacked {
		flex-direction: column;
		align-items: stretch;
		justify-content: center;
		gap: 4px;
		padding: 8px 0;
	}
	.row-top {
		display: flex;
		justify-content: space-between;
	}
	select,
	input[type='number'] {
		font: inherit;
		min-height: 44px;
		border: 0;
		background: transparent;
		color: var(--text);
		text-align: right;
	}
	input[type='number'] {
		width: 80px;
	}
	input[type='range'] {
		width: 100%;
		min-height: 44px;
		accent-color: var(--primary);
	}
	.value,
	.secondary {
		color: var(--text-secondary);
	}
	.saved {
		margin: 8px 0 0;
		text-align: right;
	}
	.secondary {
		margin: 8px 0 0;
		font-size: 15px;
	}
	.warning,
	.error {
		margin: 12px 0;
		padding: 12px;
		border-radius: 12px;
		background: var(--soft);
	}
	button.primary {
		min-width: 160px;
	}
	button:disabled {
		opacity: 0.5;
	}
</style>
