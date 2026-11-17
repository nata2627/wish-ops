// Pure renderer shared by the CLI and the web page: no fs, no DOM.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

export function safeUrl(url, { allowDataImage = false } = {}) {
  if (typeof url !== 'string') return null;
  if (allowDataImage && /^data:image\/(png|jpeg|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(url)) return url;
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

export function gridSizes(config) {
  return Object.keys(config.grids).map(Number).sort((a, b) => a - b);
}

export function pickGrid(count, config) {
  const sizes = gridSizes(config);
  return sizes.find((size) => size >= count) ?? sizes.at(-1);
}

export function paginate(items, config, layout) {
  const capacity = layout ?? gridSizes(config).at(-1);
  if (layout && !config.grids[layout]) {
    throw new Error(`layout ${layout} is not defined by the theme, use one of ${gridSizes(config).join(', ')}`);
  }
  const pages = [];
  for (let i = 0; i < items.length; i += capacity) {
    const chunk = items.slice(i, i + capacity);
    pages.push({ grid: layout ?? pickGrid(chunk.length, config), items: chunk });
  }
  return pages;
}

const round = (n) => Math.round(n * 100) / 100;

// count: items on this sheet. A short last row is centered, and unused rows are split
// above and below, so a short list does not leave the bottom of the sheet empty.
export function slotsFor(grid, config, count = Infinity) {
  const { cols, rows, image_w: imageW, image_h: imageH, text, stagger = 0 } = config.grids[grid];
  const { top, bottom, left, right } = config.area;
  const cw = (right - left) / cols;
  const ch = (bottom - top) / rows;
  const filled = Math.min(count, cols * rows);
  const usedRows = Math.ceil(filled / cols);
  const shiftY = ((rows - usedRows) * ch) / 2;
  const slots = [];
  for (let row = 0; row < rows; row++) {
    const inRow = Math.min(cols, Math.max(0, filled - row * cols));
    const shiftX = inRow && inRow < cols ? ((cols - inRow) * cw) / 2 : 0;
    for (let col = 0; col < cols; col++) {
      const [dx, dy, r, ws] = config.jitter[slots.length % config.jitter.length];
      const w = cw * imageW * ws;
      slots.push({
        x: round(left + shiftX + col * cw + (cw - w) / 2 + dx),
        // Alternate columns move up and down so the grid reads as a collage.
        y: round(top + shiftY + row * ch + dy + (col % 2 ? 1 : -1) * stagger * ch / 2),
        w: round(w),
        h: round(ch * imageH),
        r,
        k: text,
      });
    }
  }
  return slots;
}

export function formatPrice(amount, currency, locale) {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}

function priceText(item, wishlist, strings) {
  const currency = item.currency ?? wishlist.currency_default;
  if (!currency) return null;
  if (typeof item.price === 'number') return formatPrice(item.price, currency, wishlist.locale);
  if (typeof item.price_min === 'number') {
    return strings.price_from.replace('{price}', formatPrice(item.price_min, currency, wishlist.locale));
  }
  return null;
}

function checkedRange(items, locale) {
  const dates = items.map((i) => i.checked_at).filter(Boolean).sort();
  if (!dates.length) return null;
  const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const [first, last] = [new Date(dates[0]), new Date(dates.at(-1))];
  return first.getTime() === last.getTime() ? fmt.format(first) : fmt.formatRange(first, last);
}

function renderPiece(item, slot, ctx) {
  const { wishlist, strings, images } = ctx;
  // null in images means the CLI tried this image and failed: show the plate, not a broken link.
  const src = safeUrl(item.id in images ? images[item.id] : item.image_url, { allowDataImage: true });
  const href = safeUrl(item.url);
  const price = priceText(item, wishlist, strings);
  const store = item.store ?? (item.store_type === 'telegram' ? 'telegram' : null);
  const visual = src
    ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(item.name)}">`
    : `<span class="plate">${escapeHtml(strings.no_image)}</span>`;
  const label = [
    `<span class="name">${escapeHtml(item.name)}</span>`,
    price ? `<span class="price">${escapeHtml(price)}</span>` : '',
    store ? `<span class="store">${escapeHtml(store)}</span>` : '',
  ].join('');
  const inner = `<span class="frame">${visual}</span><span class="label">${label}</span>`;
  const style = `--x:${slot.x};--y:${slot.y};--w:${slot.w};--h:${slot.h};--r:${slot.r}deg;--k:${slot.k}`;
  const body = href
    ? `<a class="piece-link" href="${escapeHtml(href)}" target="_blank" rel="noopener">${inner}</a>`
    : `<span class="piece-link">${inner}</span>`;
  return `<div class="piece" data-id="${escapeHtml(item.id)}" style="${style}">${body}</div>`;
}

// widths: em per uppercase letter in the title font, measured by scripts/measure-title.mjs.
// An unknown letter counts as the widest one, so a title may come out small but never wider than the sheet.
export function titleSize(title, config) {
  const { max_size: max, max_width: width, widths, fallback } = config.title;
  const em = [...title.toUpperCase()].reduce((sum, ch) => sum + (widths[ch] ?? fallback), 0);
  return round(Math.min(max, width / Math.max(em, 0.1)));
}

export function render(wishlist, { theme, strings, layout, images = {} }) {
  const { config, css } = theme;
  const pages = paginate(wishlist.items, config, layout);
  const dates = checkedRange(wishlist.items, wishlist.locale);
  const foot = [strings.foot, dates && strings.foot_prices.replace('{dates}', dates)].filter(Boolean).join(' · ');
  const ctx = { wishlist, strings, images };

  const sheets = pages.map((page, index) => {
    const slots = slotsFor(page.grid, config, page.items.length);
    const stars = (config.stars[page.grid] ?? [])
      .map(([x, y, s, r]) => `<span class="star" aria-hidden="true" style="--x:${x};--y:${y};--s:${s};--r:${r}deg">✦</span>`)
      .join('');
    const pieces = page.items.map((item, i) => renderPiece(item, slots[i], ctx)).join('');
    const pageNo = pages.length > 1 ? ` · ${index + 1}/${pages.length}` : '';
    return `<div class="sheet"><main class="card" data-grid="${page.grid}" aria-label="${escapeHtml(wishlist.title)}">`
      + `<h1 class="word" style="--fs:${titleSize(wishlist.title, config)}">${escapeHtml(wishlist.title)}</h1>`
      + `${stars}${pieces}<p class="foot">${escapeHtml(foot + pageNo)}</p></main></div>`;
  });

  return `<!doctype html>
<html lang="${escapeHtml(wishlist.locale)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(wishlist.title)}</title>
<style>
${css}
</style>
</head>
<body>
${sheets.join('\n')}
</body>
</html>
`;
}
