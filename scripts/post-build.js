// GitHub Pages serves 404.html for unknown paths; reuse the SPA shell.
import { copyFileSync } from 'node:fs';

copyFileSync('build/index.html', 'build/404.html');
