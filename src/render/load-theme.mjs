import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const THEMES_ROOT = join(ROOT, 'themes');

export function themeDir(name) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(`bad theme name "${name}"`);
  return join(THEMES_ROOT, name);
}

// Fonts are inlined so the HTML and PDF work offline and outside the repo.
export function loadTheme(name = 'sage-collage') {
  const dir = themeDir(name);
  const config = JSON.parse(readFileSync(join(dir, 'theme.json'), 'utf8'));
  const css = readFileSync(join(dir, 'theme.css'), 'utf8').replace(/url\("((?:\.\.\/[a-z0-9-]+\/)?fonts\/[^"]+\.woff2)"\)/g, (_, file) => {
    const fontPath = resolve(dir, file);
    if (!fontPath.startsWith(THEMES_ROOT)) throw new Error(`font path escapes themes/: ${file}`);
    const data = readFileSync(fontPath).toString('base64');
    return `url("data:font/woff2;base64,${data}")`;
  });
  return { name, config, css };
}

export function loadStrings(locale) {
  const file = join(ROOT, 'web', 'i18n', `${locale}.json`);
  return JSON.parse(readFileSync(file, 'utf8')).poster;
}
