import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function themeDir(name) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(`bad theme name "${name}"`);
  return join(ROOT, 'themes', name);
}

// Fonts are inlined so the HTML and PDF work offline and outside the repo.
export function loadTheme(name = 'sage-collage') {
  const dir = themeDir(name);
  const config = JSON.parse(readFileSync(join(dir, 'theme.json'), 'utf8'));
  const css = readFileSync(join(dir, 'theme.css'), 'utf8').replace(/url\("(fonts\/[^"]+\.woff2)"\)/g, (_, file) => {
    const data = readFileSync(join(dir, file)).toString('base64');
    return `url("data:font/woff2;base64,${data}")`;
  });
  return { name, config, css };
}

export function loadStrings(locale) {
  const file = join(ROOT, 'web', 'i18n', `${locale}.json`);
  return JSON.parse(readFileSync(file, 'utf8')).poster;
}
