<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { getRepos, isMemoryOnly, type Repos } from '#lib/db/index.js';
	import {
		getDriveFolder,
		googleAuth,
		googleConfig,
		looksLikeClientId,
		isGoogleError,
		type AuthStatus,
		type DriveFolder
	} from '#lib/google/index.js';
	import { getSyncEngine, type SyncStatus } from '#lib/sync/index.js';
	import { loadStorageFacts, storageStatus, type StorageStatus } from '#lib/storage/index.js';
	import {
		AI_MODELS,
		AI_TASKS,
		DEFAULT_MODELS,
		getApiKey,
		getModels,
		removeApiKey,
		setApiKey,
		setModel,
		testKey,
		type AiModel,
		type AiTask
	} from '#lib/ai/index.js';
	import pkg from '../../../package.json';
	import { findVoice, speakText, unlockAudio } from '#lib/speech/index.js';
	import { log } from '#lib/debug/index.js';
	import {
		DEFAULT_SETTINGS,
		DEFAULT_VOICE_SETTINGS,
		LEVELS,
		NATIVE_LANGUAGE_CODES,
		NEW_PER_DAY_MAX,
		NEW_PER_DAY_MIN,
		RETENTION_MAX,
		RETENTION_MIN,
		getVoiceSettings,
		readSettings,
		setVoiceSetting,
		writeSetting,
		type AppSettings,
		type Level,
		type SilenceMs,
		type VoiceSettingKey,
		type VoiceSettings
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
	let storage = $state<StorageStatus | null>(null);
	const refreshStorage = () =>
		loadStorageFacts().then(
			(f) => (storage = storageStatus(f)),
			() => {}
		);
	let loaded = $state(false);
	let saveError = $state('');
	let saved = $state(false);

	let retentionInfoOpen = $state(false);
	let googleStatus = $state<AuthStatus>(googleAuth.status);
	let googleMessage = $state('');
	let clientIdInput = $state('');
	let hasClientId = $state(false);
	let configMessage = $state('');

	let hasKey = $state(false);
	let keyInput = $state('');
	let keyMessage = $state('');
	let keyBusy = $state(false);
	let models = $state<Record<AiTask, AiModel>>({ ...DEFAULT_MODELS });

	let voice = $state<VoiceSettings>({ ...DEFAULT_VOICE_SETTINGS });
	const speechRateOptions = [
		{ label: 'Slower', value: 0.8 },
		{ label: 'Normal', value: 1 },
		{ label: 'Faster', value: 1.2 }
	];
	const silenceOptions: { label: string; value: SilenceMs }[] = [
		{ label: '1.5 s', value: 1500 },
		{ label: '2 s', value: 2000 },
		{ label: '3 s', value: 3000 }
	];

	const taskLabels: Record<AiTask, string> = {
		notesImport: 'Notes import',
		writingExercise: 'Writing exercises',
		writingCorrection: 'Writing corrections',
		conversation: 'Conversation',
		conversationSummary: 'Conversation summary',
		checkIn: 'Check-in',
		findDuplicates: 'Find duplicates'
	};

	let folder = $state<DriveFolder | null>(null);

	let syncStatus = $state<SyncStatus>({ kind: 'idle' });
	let syncUnsubscribe: (() => void) | undefined;

	function refreshFolder() {
		getDriveFolder().then(
			(f) => (folder = f),
			() => {}
		);
	}

	function syncNow() {
		void getSyncEngine()
			.then((e) => e.sync())
			.then(refreshFolder);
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
				return 'Paused. Changes are saved on this device';
			case 'no-folder':
				return 'Drive folder not found. Try again.';
			case 'error':
				return `Sync failed: ${s.message}`;
		}
	}

	onMount(() => {
		const unsubscribe = googleAuth.onStatusChange((s) => (googleStatus = s));
		googleConfig.load().then(
			(c) => {
				clientIdInput = c.clientId;
				hasClientId = !!c.clientId;
				void googleAuth.prepare();
			},
			() => {}
		);
		refreshFolder();
		getSyncEngine().then(
			(e) =>
				(syncUnsubscribe = e.subscribe((s) => {
					syncStatus = s;
					void refreshStorage();
				}))
		);
		(async () => {
			try {
				repos = await getRepos();
				settings = await readSettings(repos);
				memoryOnly = await isMemoryOnly();
				hasKey = !!(await getApiKey(repos));
				models = await getModels(repos);
				voice = await getVoiceSettings(repos);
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

	async function saveKey() {
		if (!repos) return;
		const key = keyInput.trim();
		if (!key) {
			keyMessage = 'Paste your API key first.';
			return;
		}
		try {
			await setApiKey(repos, key);
			keyInput = '';
			hasKey = true;
			keyMessage = 'Key saved on this device.';
		} catch (e) {
			keyMessage = `Could not save: ${e instanceof Error ? e.message : String(e)}`;
		}
	}

	// Tests the typed key, or the saved one when the field is empty. Never shows the key.
	async function testKeyNow() {
		if (!repos) return;
		const key = keyInput.trim() || (await getApiKey(repos)) || '';
		if (!key) {
			keyMessage = 'Paste your API key first.';
			return;
		}
		keyBusy = true;
		keyMessage = 'Testing key…';
		const result = await testKey(key);
		keyBusy = false;
		keyMessage = result.ok ? 'Key works' : result.error.message;
	}

	async function removeKey() {
		if (!repos) return;
		try {
			await removeApiKey(repos);
			keyInput = '';
			hasKey = false;
			keyMessage = 'Key removed from this device.';
		} catch (e) {
			keyMessage = `Could not remove: ${e instanceof Error ? e.message : String(e)}`;
		}
	}

	async function saveModel(task: AiTask, value: string) {
		if (!repos) return;
		saveError = '';
		saved = false;
		try {
			models[task] = await setModel(repos, task, value);
			saved = true;
		} catch (e) {
			saveError = `Could not save: ${e instanceof Error ? e.message : String(e)}`;
		}
	}

	let voiceTest = $state('');
	let voiceTesting = $state(false);

	/** Plays a sentence so the user can check they hear the tutor. Must start from a tap. */
	async function testVoice() {
		unlockAudio();
		voiceTesting = true;
		voiceTest = '';
		try {
			const v = await findVoice(settings.language);
			if (!v) {
				voiceTest = 'No voice for this language on this device.';
				log('warn', 'tts', `Test voice: no voice for ${settings.language}`);
				return;
			}
			log('info', 'tts', 'Test voice: start');
			await speakText('Hola, soy tu tutor. ¿Me oyes bien?', { voice: v, rate: voice.speechRate });
			voiceTest = 'Did you hear it? If not, turn up the volume.';
		} catch (e) {
			voiceTest = `Could not play: ${e instanceof Error ? e.message : String(e)}`;
			log('warn', 'tts', `Test voice failed: ${voiceTest}`);
		} finally {
			voiceTesting = false;
		}
	}

	async function saveVoice<K extends VoiceSettingKey>(key: K, value: VoiceSettings[K]) {
		if (!repos) return;
		saveError = '';
		saved = false;
		try {
			voice[key] = await setVoiceSetting(repos, key, value);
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
			const c = await googleConfig.save({ clientId });
			hasClientId = !!c.clientId;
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
			() => {
				googleMessage = 'Connected to Google.';
				// Finds or creates the "langapp" folder in Drive, then syncs.
				syncNow();
			},
			(e) => {
				googleMessage = isGoogleError(e, 'offline')
					? 'You seem to be offline. Try again when you are connected.'
					: 'Google sign-in did not finish. Try again.';
			}
		);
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
					<span class="label-with-info">
						<label for="retention">Target retention</label>
						<button
							type="button"
							class="info"
							aria-label="About target retention"
							aria-expanded={retentionInfoOpen}
							aria-controls="retention-info"
							onclick={() => (retentionInfoOpen = !retentionInfoOpen)}
						>
							i
						</button>
					</span>
					<span class="value">{percent(settings.retention)}</span>
				</div>
				{#if retentionInfoOpen}
					<p id="retention-info" class="info-text">
						How many cards you want to still remember when they come up for review. Higher means you
						review more often and remember more; lower means fewer reviews but more forgetting.
						About 90% is a good balance.
					</p>
				{/if}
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
			<div class="row">
				<button type="button" onclick={saveGoogleConfig}>Save</button>
			</div>
		</div>
		{#if configMessage}
			<p class="secondary" role="status">{configMessage}</p>
		{:else if !hasClientId}
			<p class="secondary">Paste your Google client ID to connect.</p>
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
		<details class="help">
			<summary>Google Cloud setup for Doc import</summary>
			<ol>
				<li>
					Open <a href="https://console.cloud.google.com" target="_blank" rel="noreferrer">
						console.cloud.google.com
					</a>
					and pick your langapp project. APIs &amp; Services, Library, search
					<b>Google Docs API</b>, Enable.
				</li>
				<li>
					Google Auth Platform (OAuth consent screen), Data access, Add or remove scopes. Tick
					<code>…/auth/documents.readonly</code> (or paste
					<code>https://www.googleapis.com/auth/documents.readonly</code>), Update, Save.
				</li>
				<li>
					If the app is still in Testing: Audience, Test users, Add users, enter your Google
					account, Save.
				</li>
				<li>
					In the app: Import notes, paste the Doc link, Fetch doc. Google asks once to let the app
					see your Docs; allow it. If you see "Google hasn't verified this app", choose Advanced,
					then Continue.
				</li>
			</ol>
		</details>
		<div class="rows">
			<div class="row">
				<span>Drive folder</span>
				<span class="value" data-testid="drive-folder">
					{folder ? folder.name : 'Created when you connect'}
				</span>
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
					disabled={googleStatus === 'disconnected' || syncStatus.kind === 'syncing'}
					onclick={googleStatus === 'needs-reconnect' ? connectGoogle : syncNow}
					data-testid="sync-now"
				>
					{googleStatus === 'needs-reconnect' ? 'Reconnect and sync' : 'Sync now'}
				</button>
			</div>
		</div>
	</section>

	<section aria-labelledby="ai-heading">
		<h2 id="ai-heading">AI</h2>
		<div class="rows">
			<div class="row">
				<span>Provider</span>
				<span class="value">Claude</span>
			</div>
		</div>
		<form
			onsubmit={(e) => {
				e.preventDefault();
				void saveKey();
			}}
		>
			<div class="field">
				<label for="ai-key">API key</label>
				<input
					id="ai-key"
					type="password"
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					placeholder={hasKey ? 'Paste a new key to replace it' : 'Paste your key'}
					bind:value={keyInput}
				/>
			</div>
			<div class="row">
				<span>Key</span>
				<span class="value" data-testid="ai-key-status">
					{hasKey ? 'On this device' : 'Not set'}
				</span>
			</div>
			<div class="actions">
				<button type="submit" class="primary" disabled={!loaded || !keyInput.trim()}>Save</button>
				<button
					type="button"
					disabled={!loaded || keyBusy || (!keyInput.trim() && !hasKey)}
					onclick={testKeyNow}
				>
					Test
				</button>
				<button type="button" disabled={!loaded || !hasKey || keyBusy} onclick={removeKey}>
					Remove
				</button>
			</div>
		</form>
		{#if keyMessage}
			<p class="secondary" role="status">{keyMessage}</p>
		{/if}
		<div class="rows">
			{#each AI_TASKS as task (task)}
				<div class="row">
					<label for="model-{task}">{taskLabels[task]}</label>
					<select
						id="model-{task}"
						disabled={!loaded}
						value={models[task]}
						onchange={(e) => saveModel(task, e.currentTarget.value)}
					>
						{#each AI_MODELS as model (model)}
							<option value={model}>{model}</option>
						{/each}
					</select>
				</div>
			{/each}
		</div>
		<p class="secondary">
			Set a spending limit in the Claude Console. The key stays on this device.
		</p>
	</section>

	<section aria-labelledby="voice-heading">
		<h2 id="voice-heading">Voice</h2>
		<div class="rows">
			<div class="row">
				<label for="speak-replies">Speak replies</label>
				<input
					id="speak-replies"
					type="checkbox"
					disabled={!loaded}
					checked={voice.speakReplies}
					onchange={(e) => saveVoice('speakReplies', e.currentTarget.checked)}
				/>
			</div>
			<div class="row">
				<label for="speech-rate">Speech rate</label>
				<select
					id="speech-rate"
					disabled={!loaded}
					value={String(voice.speechRate)}
					onchange={(e) => saveVoice('speechRate', Number(e.currentTarget.value))}
				>
					{#each speechRateOptions as o (o.label)}
						<option value={String(o.value)}>{o.label}</option>
					{/each}
				</select>
			</div>
			<div class="row">
				<label for="silence-ms">Hands-free pause before sending</label>
				<select
					id="silence-ms"
					disabled={!loaded}
					value={String(voice.silenceMs)}
					onchange={(e) => saveVoice('silenceMs', Number(e.currentTarget.value) as SilenceMs)}
				>
					{#each silenceOptions as o (o.value)}
						<option value={String(o.value)}>{o.label}</option>
					{/each}
				</select>
			</div>
		</div>
		<p>
			<button type="button" onclick={testVoice} disabled={voiceTesting} data-testid="test-voice">
				{voiceTesting ? 'Playing…' : 'Test voice'}
			</button>
		</p>
		{#if voiceTest}
			<p class="secondary" role="status" data-testid="test-voice-result">{voiceTest}</p>
		{/if}
		<p class="secondary">
			Voice works best in Chrome. On iPhone, speech recognition may be unreliable. If the tutor is
			silent in silent mode, start a voice action with a tap first (Test voice or Hands-free).
		</p>
	</section>

	<section aria-labelledby="data-heading">
		<h2 id="data-heading">Data</h2>
		{#if memoryOnly}
			<p class="warning" role="alert">
				This browser is not keeping your data. Changes will be lost when you close the app.
			</p>
		{/if}
		{#if storage}
			<div class="rows" data-testid="storage-status">
				<div class="row">
					<span>Storage</span>
					<span class="value" data-testid="storage-where">{storage.where}</span>
				</div>
				{#if storage.kept}
					<div class="row">
						<span>Kept</span>
						<span class="value" data-testid="storage-kept">{storage.kept}</span>
					</div>
				{/if}
				<div class="row">
					<span>Drive backup</span>
					<span class="value" data-testid="storage-drive">{storage.drive}</span>
				</div>
			</div>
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
		<p class="secondary">
			<a href={resolve('/settings/debug')}>Debug log</a> (copy it to report a problem)
		</p>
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
	input[type='checkbox'] {
		width: 24px;
		height: 24px;
		margin: 0;
		accent-color: var(--primary);
	}
	input[type='range'] {
		width: 100%;
		min-height: 44px;
		accent-color: var(--primary);
	}
	.value,
	.label-with-info {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	.info {
		width: 22px;
		height: 22px;
		min-height: 0;
		padding: 0;
		border-radius: 50%;
		border: 1px solid var(--text-secondary);
		background: none;
		color: var(--text-secondary);
		font:
			italic 600 13px/1 Georgia,
			serif;
		cursor: pointer;
	}
	.info-text {
		margin: 0;
		font-size: 14px;
		color: var(--text-secondary);
	}
	.help {
		margin: 0 16px 16px;
		font-size: 15px;
	}
	.help summary {
		cursor: pointer;
		color: var(--text-secondary);
	}
	.help ol {
		padding-left: 20px;
	}
	.help li {
		margin-bottom: 8px;
	}
	.help code {
		word-break: break-all;
	}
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
	.actions {
		display: flex;
		gap: 8px;
		padding: 12px 0;
		border-bottom: 1px solid var(--divider);
	}
	.actions button {
		flex: 1;
	}
	button.primary {
		min-width: 160px;
	}
	button:disabled {
		opacity: 0.5;
	}
</style>
