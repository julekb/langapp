// GitHub Pages serves 404.html for unknown paths; reuse the SPA shell so deep links work.
import { copyFileSync, writeFileSync } from 'node:fs';

copyFileSync('build/index.html', 'build/404.html');
writeFileSync('build/.nojekyll', '');
