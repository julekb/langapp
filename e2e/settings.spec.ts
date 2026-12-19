import { expect, test, type Page } from '@playwright/test';

const CLAUDE_URL = 'https://api.anthropic.com/v1/messages';

/** Mocks the Claude Messages endpoint used by the Test button (no real API calls). */
async function mockClaude(page: Page, status: number, body: unknown) {
	await page.route(CLAUDE_URL, (route) =>
		route.fulfill({
			status,
			contentType: 'application/json',
			body: JSON.stringify(body)
		})
	);
}

const aiSection = (page: Page) => page.locator('section[aria-labelledby="ai-heading"]');

const okReply = {
	id: 'msg_test',
	type: 'message',
	role: 'assistant',
	model: 'claude-haiku-5-5',
	content: [{ type: 'text', text: 'Hi' }],
	stop_reason: 'end_turn',
	stop_sequence: null,
	usage: { input_tokens: 1, output_tokens: 1 }
};

const authError = {
	type: 'error',
	error: { type: 'authentication_error', message: 'invalid x-api-key' }
};

test('settings persist across reloads', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

	const perDay = page.getByLabel('New cards per day');
	await expect(perDay).toHaveValue('20');
	await perDay.fill('15');
	await perDay.blur();
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();
	await page.getByLabel('Level').selectOption('B1');
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();

	await page.reload();
	await expect(page.getByLabel('New cards per day')).toHaveValue('15');
	await expect(page.getByLabel('Level')).toHaveValue('B1');
});

test('Google section asks for a client ID only, with no folder picker', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByRole('heading', { name: 'Google' })).toBeVisible();
	await expect(page.getByText('Paste your Google client ID to connect.')).toBeVisible();
	await expect(page.getByLabel('Client ID')).toBeVisible();
	const google = page.locator('section[aria-labelledby="google-heading"]');
	await expect(google.getByText('API key')).toHaveCount(0);
	await expect(page.getByTestId('drive-folder')).toHaveText('Created when you connect');
	await expect(page.getByRole('button', { name: /choose folder/i })).toHaveCount(0);
});

test('AI section: save, test and remove the key without showing it', async ({ page }) => {
	const key = 'sk-ant-test-key-1234';
	await mockClaude(page, 200, okReply);
	await page.goto('/settings');
	await expect(page.getByRole('heading', { name: 'AI', exact: true })).toBeVisible();
	await expect(page.getByTestId('ai-key-status')).toHaveText('Not set');

	await page.getByLabel('API key').fill(key);
	await aiSection(page).getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Key saved on this device.')).toBeVisible();
	await expect(page.getByLabel('API key')).toHaveValue('');
	await expect(page.getByTestId('ai-key-status')).toHaveText('On this device');
	await expect(page.locator('body')).not.toContainText(key);

	await aiSection(page).getByRole('button', { name: 'Test', exact: true }).click();
	await expect(page.getByText('Key works', { exact: true })).toBeVisible();

	await page.reload();
	await expect(page.getByTestId('ai-key-status')).toHaveText('On this device');
	await expect(page.locator('body')).not.toContainText(key);

	await aiSection(page).getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(page.getByText('Key removed from this device.')).toBeVisible();
	await expect(page.getByTestId('ai-key-status')).toHaveText('Not set');
});

test('AI section: a rejected key shows the error message', async ({ page }) => {
	await mockClaude(page, 401, authError);
	await page.goto('/settings');
	await page.getByLabel('API key').fill('sk-ant-bad-key');
	await aiSection(page).getByRole('button', { name: 'Test', exact: true }).click();
	await expect(page.getByText('API key not valid', { exact: true })).toBeVisible();
});

test('AI section: changing a model saves it per task', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByLabel('Notes import')).toHaveValue('claude-sonnet-5-5');
	await expect(page.getByLabel('Writing exercises')).toHaveValue('claude-haiku-5-5');
	await expect(page.getByLabel('Writing corrections')).toHaveValue('claude-sonnet-5-5');

	await page.getByLabel('Notes import').selectOption('claude-opus-5-5');
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();

	await page.reload();
	await expect(page.getByLabel('Notes import')).toHaveValue('claude-opus-5-5');
	await expect(page.getByLabel('Writing exercises')).toHaveValue('claude-haiku-5-5');
});

test('AI section: pickers for conversation tasks render and save', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByLabel('Conversation', { exact: true })).toHaveValue('claude-haiku-5-5');
	await expect(page.getByLabel('Conversation summary', { exact: true })).toBeVisible();
	await expect(page.getByLabel('Check-in', { exact: true })).toBeVisible();

	await page.getByLabel('Check-in', { exact: true }).selectOption('claude-sonnet-5-5');
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();

	await page.reload();
	await expect(page.getByLabel('Check-in', { exact: true })).toHaveValue('claude-sonnet-5-5');
});

test('Voice section: save each option and keep it after reload', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByRole('heading', { name: 'Voice', exact: true })).toBeVisible();
	await expect(page.getByLabel('Speak replies')).toBeChecked();
	await expect(page.getByLabel('Speech rate')).toHaveValue('1');
	await expect(page.getByLabel('Hands-free pause before sending')).toHaveValue('2000');
	await expect(
		page.getByText('Voice works best in Chrome. On iPhone, speech recognition may be unreliable.')
	).toBeVisible();

	await page.getByLabel('Speak replies').uncheck();
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();
	await page.getByLabel('Speech rate').selectOption('0.8');
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();
	await page.getByLabel('Hands-free pause before sending').selectOption('3000');
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();

	await page.reload();
	await expect(page.getByLabel('Speak replies')).not.toBeChecked();
	await expect(page.getByLabel('Speech rate')).toHaveValue('0.8');
	await expect(page.getByLabel('Hands-free pause before sending')).toHaveValue('3000');

	await page.getByLabel('Speak replies').check();
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();
	await page.getByLabel('Speech rate').selectOption('1.2');
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();
	await page.getByLabel('Hands-free pause before sending').selectOption('1500');
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();

	await page.reload();
	await expect(page.getByLabel('Speak replies')).toBeChecked();
	await expect(page.getByLabel('Speech rate')).toHaveValue('1.2');
	await expect(page.getByLabel('Hands-free pause before sending')).toHaveValue('1500');
});

test('target retention has an info point', async ({ page }) => {
	await page.goto('/settings');
	const info = page.getByRole('button', { name: 'About target retention' });
	await expect(info).toHaveAttribute('aria-expanded', 'false');
	await expect(page.getByText(/About 90% is a good balance/)).toBeHidden();
	await info.click();
	await expect(info).toHaveAttribute('aria-expanded', 'true');
	await expect(page.getByText(/About 90% is a good balance/)).toBeVisible();
	await info.click();
	await expect(page.getByText(/About 90% is a good balance/)).toBeHidden();
});
