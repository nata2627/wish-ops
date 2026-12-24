import { render } from '../src/render/render.mjs';
import { parseWishlist, validateWishlist } from '../src/schema/validate.mjs';
import { decodeShare, encodeShare } from '../src/share.mjs';

const ROOT = new URL('../', import.meta.url);
const EXAMPLE = new URL('examples/wishlist.example.json', ROOT);
const DRAFT_KEY = 'wish-ops.draft';
const LANG_KEY = 'wish-ops.lang';
// A Telegram message holds at most 4096 characters, the strictest of the common messengers.
const MESSENGER_LIMIT = 4096;

const $ = (selector) => document.querySelector(selector);
const input = $('#json');
const frame = $('#poster');

const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, key) => values[key]);

// Storage can throw in private windows; the page works without it.
const storage = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* not persisted */ }
  },
};

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const strings = Object.fromEntries(await Promise.all(
  ['en', 'ru'].map(async (locale) => [locale, await fetchJson(new URL(`web/i18n/${locale}.json`, ROOT))]),
));

let lang = storage.get(LANG_KEY) ?? (navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en');
const ui = () => strings[lang].ui;

function applyLanguage() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = ui()[el.dataset.i18n];
  input.placeholder = ui().placeholder;
  for (const button of document.querySelectorAll('[data-lang]')) {
    button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
  }
  const count = $('#count').dataset.count;
  if (count) $('#count').textContent = fill(ui().items, { count });
}

const themes = new Map();

// Same files as the CLI theme loader; fonts stay as links instead of being inlined.
function loadTheme(name) {
  if (!themes.has(name)) {
    const base = new URL(`themes/${name}/`, ROOT);
    const promise = Promise.all([
      fetchJson(new URL('theme.json', base)),
      fetch(new URL('theme.css', base)).then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      }),
    ]).then(([config, css]) => ({
      name,
      config,
      css: css.replace(/url\("((?:\.\.\/[a-z0-9-]+\/)?fonts\/[^"]+)"\)/g, (_, file) => `url("${new URL(file, base).href}")`),
    }));
    promise.catch(() => themes.delete(name));
    themes.set(name, promise);
  }
  return themes.get(name);
}

// Relative image_file paths only make sense for a file loaded from this site, like the example.
let imageBase = null;

function linkedImages(wishlist) {
  if (!imageBase) return {};
  return Object.fromEntries(wishlist.items
    .filter((item) => item.image_file && !item.image_url)
    .map((item) => [item.id, new URL(item.image_file, imageBase).href]));
}

// Photos that failed in the browser, by address, so a changed link gets another try.
const broken = new Set();
// Photos picked on this page, by item id. They live in memory only and never go into a link.
const uploads = new Map();

function posterImages(wishlist) {
  const images = linkedImages(wishlist);
  for (const item of wishlist.items) {
    const src = images[item.id] ?? item.image_url;
    if (uploads.has(item.id)) images[item.id] = uploads.get(item.id);
    else if (src && broken.has(src)) images[item.id] = null;
  }
  return images;
}

function showMissing(wishlist, images) {
  const box = $('#missing');
  const items = wishlist.items.filter((item) => uploads.has(item.id) || !(item.id in images ? images[item.id] : item.image_url));
  box.hidden = items.length === 0;
  box.querySelector('ul').replaceChildren(...items.map((item) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = item.name;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.item = item.id;
    button.textContent = uploads.has(item.id) ? ui().replace_photo : ui().add_photo;
    li.append(name, button);
    return li;
  }));
}

// The poster that is on screen and valid; print and share act on it.
let shown = null;

function setShown(wishlist) {
  shown = wishlist;
  $('#print').disabled = !wishlist;
  $('#share').disabled = !wishlist;
  $('#share-box').hidden = true;
}

function showErrors(errors) {
  const box = $('#errors');
  box.hidden = errors.length === 0;
  box.querySelector('ul').replaceChildren(...errors.map((text) => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  }));
  $('.preview').classList.toggle('stale', errors.length > 0 && !frame.hidden);
  // A stale poster stays visible for context but is not printed or shared.
  if (errors.length) setShown(null);
}

function showPoster(html, wishlist) {
  frame.srcdoc = html;
  frame.hidden = false;
  $('#empty').hidden = true;
  $('#count').dataset.count = wishlist.items.length;
  $('#count').textContent = fill(ui().items, { count: wishlist.items.length });
  setShown(wishlist);
}

function clearPoster() {
  frame.hidden = true;
  frame.removeAttribute('srcdoc');
  $('#empty').hidden = false;
  $('#count').textContent = '';
  delete $('#count').dataset.count;
  setShown(null);
}

// A list opened from a friend's link must not replace the visitor's own draft.
let viewing = false;

function setViewing(value) {
  viewing = value;
  document.body.classList.toggle('viewing', value);
}

let generation = 0;

async function update() {
  const text = input.value;
  if (!viewing) storage.set(DRAFT_KEY, text);
  const current = ++generation;
  if (!text.trim()) {
    showErrors([]);
    clearPoster();
    return;
  }
  const parsed = parseWishlist(text);
  const checked = parsed.ok ? validateWishlist(parsed.data) : parsed;
  if (!checked.ok) {
    showErrors(checked.errors);
    return;
  }
  const wishlist = parsed.data;
  const themeName = wishlist.theme ?? 'sage-collage';
  let theme;
  try {
    theme = await loadTheme(themeName);
  } catch {
    if (current === generation) showErrors([fill(ui().theme_missing, { theme: themeName })]);
    return;
  }
  if (current !== generation) return;
  const images = posterImages(wishlist);
  const html = render(wishlist, { theme, strings: strings[wishlist.locale].poster, images });
  showErrors([]);
  showMissing(wishlist, images);
  showPoster(html, wishlist);
}

async function openShared() {
  imageBase = null;
  uploads.clear();
  try {
    input.value = JSON.stringify(await decodeShare(location.hash), null, 2);
  } catch {
    setViewing(false);
    clearPoster();
    showErrors([ui().share_broken]);
    return;
  }
  setViewing(true);
  await update();
}

// The poster scales with its width, so the frame follows the document height.
function fitFrame() {
  const doc = frame.contentDocument;
  if (doc?.documentElement) frame.style.height = `${doc.documentElement.scrollHeight}px`;
}

let observer;
frame.addEventListener('load', () => {
  observer?.disconnect();
  const doc = frame.contentDocument;
  if (!doc?.body) return;
  observer = new ResizeObserver(fitFrame);
  observer.observe(doc.body);
  fitFrame();
  // The frame runs no scripts, so failed images are found from here once it has loaded.
  const failed = [...doc.querySelectorAll('.frame img')]
    .filter((img) => img.complete && img.naturalWidth === 0 && !img.src.startsWith('data:'))
    .map((img) => img.getAttribute('src'));
  if (failed.length) {
    failed.forEach((src) => broken.add(src));
    update();
  }
});

const MAX_SIDE = 1200;

// Large phone photos are scaled down so the page stays responsive and printing stays fast.
async function readPhoto(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  // PNG keeps the transparency of cut out photos.
  return file.type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.88);
}

let photoTarget = null;
const photoInput = $('#photo-input');

$('#missing').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-item]');
  if (!button) return;
  photoTarget = button.dataset.item;
  photoInput.value = '';
  photoInput.click();
});

photoInput.addEventListener('change', async () => {
  const [file] = photoInput.files;
  if (!file || !photoTarget) return;
  try {
    uploads.set(photoTarget, await readPhoto(file));
  } catch {
    showErrors([fill(ui().photo_failed, { file: file.name })]);
    return;
  }
  update();
});

let timer;
input.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(update, 250);
});
input.addEventListener('paste', () => { imageBase = null; });

$('#example').addEventListener('click', async () => {
  try {
    const res = await fetch(EXAMPLE);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    input.value = await res.text();
  } catch {
    showErrors([fill(ui().load_failed, { file: 'examples/wishlist.example.json' })]);
    return;
  }
  imageBase = EXAMPLE;
  uploads.clear();
  update();
});

$('#clear').addEventListener('click', () => {
  input.value = '';
  imageBase = null;
  uploads.clear();
  update();
  input.focus();
});

$('#print').addEventListener('click', () => frame.contentWindow.print());

$('#share').addEventListener('click', async () => {
  // Photos given as files next to the example become links, so friends see them too.
  const images = linkedImages(shown);
  const items = shown.items.map((item) => (images[item.id] ? { ...item, image_url: images[item.id] } : item));
  const url = new URL(location.href);
  url.hash = await encodeShare({ ...shown, items });
  const link = url.href;
  const field = $('#share-url');
  field.value = link;
  $('#share-box').hidden = false;
  let status;
  try {
    await navigator.clipboard.writeText(link);
    status = fill(ui().share_copied, { length: link.length });
  } catch {
    field.select();
    status = fill(ui().share_select, { length: link.length });
  }
  if (link.length > MESSENGER_LIMIT) status += ` ${fill(ui().share_long, { limit: MESSENGER_LIMIT })}`;
  if (uploads.size || shown.items.some((item) => item.image_url?.startsWith('data:'))) status += ` ${ui().share_no_files}`;
  $('#share-status').textContent = status;
});

$('#edit-copy').addEventListener('click', () => {
  history.replaceState(null, '', location.pathname + location.search);
  setViewing(false);
  storage.set(DRAFT_KEY, input.value);
  input.focus();
});

window.addEventListener('hashchange', () => {
  if (location.hash) openShared();
});

for (const button of document.querySelectorAll('[data-lang]')) {
  button.addEventListener('click', () => {
    lang = button.dataset.lang;
    storage.set(LANG_KEY, lang);
    applyLanguage();
  });
}

applyLanguage();
if (location.hash) {
  await openShared();
} else {
  input.value = storage.get(DRAFT_KEY) ?? '';
  await update();
}
document.body.dataset.ready = 'true';
