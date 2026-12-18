// Regenerates static/icons/*.png from an inline SVG. Usage: node scripts/make-icons.mjs
import { chromium } from '@playwright/test';
import process from 'node:process';

/** @param {number} size */
const svg = (
	size
) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#111111"/>
<text x="256" y="330" font-family="Helvetica, Arial, sans-serif" font-size="260" font-weight="700" fill="#ffffff" text-anchor="middle">Ñ</text>
</svg>`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
for (const size of [192, 512]) {
	const page = await browser.newPage({ viewport: { width: size, height: size } });
	await page.setContent(`<body style="margin:0">${svg(size)}</body>`);
	await page.screenshot({ path: `static/icons/icon-${size}.png` });
}
await browser.close();
