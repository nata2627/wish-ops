import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parseWishlist, validateWishlist } from './schema/validate.mjs';
import { render } from './render/render.mjs';
import { loadTheme, loadStrings } from './render/load-theme.mjs';
import { cutoutImages } from './cutout.mjs';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif' };
const IMAGE_TYPES = new Set(Object.values(MIME));

export class WishlistError extends Error {
  constructor(file, errors) {
    super(`${file} is not a valid wishlist:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
    this.errors = errors;
  }
}

export async function readWishlist(file) {
  const parsed = parseWishlist(await readFile(file, 'utf8'));
  if (!parsed.ok) throw new WishlistError(file, parsed.errors);
  const { ok, errors } = validateWishlist(parsed.data);
  if (!ok) throw new WishlistError(file, errors);
  return parsed.data;
}

const toDataUri = (type, bytes) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;

async function fetchImage(url, timeoutMs) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; wish-ops/0.1)', accept: 'image/avif,image/webp,image/png,image/jpeg,*/*' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const declared = (res.headers.get('content-type') ?? '').split(';')[0].trim();
  // Some stores serve photos as application/octet-stream, so trust the bytes over the header.
  const type = sniffImage(bytes) ?? (IMAGE_TYPES.has(declared) ? declared : null);
  if (!type) throw new Error(`not an image (${declared || 'no content-type'})`);
  return toDataUri(type, bytes);
}

export function sniffImage(bytes) {
  const ascii = (start, end) => bytes.subarray(start, end).toString('latin1');
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 4) === 'GIF8') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(8, 12))) return 'image/avif';
  return null;
}

// Local files win over URLs; a URL that fails is reported and the poster shows a plate.
export async function embedImages(wishlist, baseDir, { timeoutMs = 15000, log = () => {} } = {}) {
  const images = {};
  await Promise.all(wishlist.items.map(async (item) => {
    if (item.image_file) {
      const path = resolve(baseDir, item.image_file);
      const type = MIME[extname(path).toLowerCase()];
      if (!type) throw new Error(`${item.id}: unsupported image type ${extname(path) || '(none)'} in ${item.image_file}`);
      images[item.id] = toDataUri(type, await readFile(path));
    } else if (item.image_url && !item.image_url.startsWith('data:')) {
      try {
        images[item.id] = await fetchImage(item.image_url, timeoutMs);
      } catch (err) {
        images[item.id] = null;
        log(`warning: ${item.id}: image not loaded (${err.message}), the poster shows a plate`);
      }
    }
  }));
  return images;
}

export async function writePdf(html, file, page) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage();
    await tab.setContent(html, { waitUntil: 'load' });
    await tab.evaluate(() => document.fonts.ready);
    await tab.pdf({ path: file, width: `${page.width_mm}mm`, height: `${page.height_mm}mm`, printBackground: true, preferCSSPageSize: true });
  } finally {
    await browser.close();
  }
}

export async function build(file, { out = 'output', layout, pdf = true, cutout = false, model, log = console.error } = {}) {
  const wishlist = await readWishlist(file);
  const theme = loadTheme(wishlist.theme ?? 'sage-collage');
  let images = await embedImages(wishlist, dirname(resolve(file)), { log });
  if (cutout) images = { ...images, ...cutoutImages(images, { model, cacheDir: join(out, '.cutout'), log }) };
  const html = render(wishlist, { theme, strings: loadStrings(wishlist.locale), layout, images });
  await mkdir(out, { recursive: true });
  const name = basename(file, extname(file));
  const htmlFile = join(out, `${name}.html`);
  await writeFile(htmlFile, html);
  const result = { html: htmlFile };
  if (pdf) {
    result.pdf = join(out, `${name}.pdf`);
    await writePdf(html, result.pdf, theme.config.page);
  }
  return result;
}
