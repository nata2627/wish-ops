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

// Balanced row counts avoid lonely trailing cards (e.g. 10 items as 2+3+3+2 instead of 3+3+3+1).
const BALANCED_ROWS = {
  1: [1],
  2: [1, 1],
  3: [2, 1],
  4: [2, 2],
  5: [2, 1, 2],
  6: [2, 2, 2],
  7: [2, 3, 2],
  8: [3, 2, 3],
  9: [3, 3, 3],
  10: [2, 3, 3, 2],
  11: [3, 2, 3, 3],
  12: [3, 3, 3, 3],
  13: [3, 4, 3, 3],
  14: [4, 3, 4, 3],
  15: [4, 4, 4, 3],
  16: [4, 4, 4, 4],
};

function splitPlain(count, maxCols) {
  if (count <= 0) return [];
  if (count <= maxCols) return [count];
  if (count === 4 && maxCols === 3) return [2, 2];
  if (count === 5 && maxCols === 3) return [3, 2];
  if (BALANCED_ROWS[count] && Math.max(...BALANCED_ROWS[count]) <= maxCols) return BALANCED_ROWS[count];
  const rows = [];
  let left = count;
  while (left > 0) {
    const take = left > maxCols && left - maxCols === 1 ? maxCols - 1 : Math.min(maxCols, left);
    rows.push(take);
    left -= take;
  }
  return rows;
}

// Plans rows for either a plain count or an item array (keeping adjacent bundle items on one row).
export function planRows(countOrItems, grid, config) {
  const { cols, rows } = config.grids[grid];
  const maxItems = cols * rows;
  if (!Array.isArray(countOrItems)) {
    const filled = Math.min(countOrItems, maxItems);
    const counts = BALANCED_ROWS[filled] ?? splitPlain(filled, cols);
    return counts.map((count) => ({ count, bundle: null }));
  }
  const items = countOrItems.slice(0, maxItems);
  const hasBundles = items.some((item) => item.bundle);
  if (!hasBundles) {
    const counts = BALANCED_ROWS[items.length] ?? splitPlain(items.length, cols);
    return counts.map((count) => ({ count, bundle: null }));
  }

  const maxCols = Math.max(cols, items.length > 12 ? 4 : 3);
  const specs = [];
  let i = 0;
  while (i < items.length) {
    const b = items[i].bundle;
    if (b) {
      let j = i + 1;
      while (j < items.length && items[j].bundle === b) j += 1;
      const len = j - i;
      if (len >= 2) {
        for (const n of splitPlain(len, Math.min(4, maxCols))) specs.push({ count: n, bundle: b });
        i = j;
        continue;
      }
    }
    let j = i + 1;
    while (j < items.length) {
      const nb = items[j].bundle;
      if (nb && j + 1 < items.length && items[j + 1].bundle === nb) break;
      j += 1;
    }
    for (const n of splitPlain(j - i, maxCols)) specs.push({ count: n, bundle: null });
    i = j;
  }
  return specs;
}

// countOrItems: number of items on this sheet, or the items array itself (used to group bundles).
export function slotsFor(grid, config, countOrItems = Infinity) {
  const { cols, rows, image_w: imageW, image_h: imageH, text, stagger = 0 } = config.grids[grid];
  const { top, bottom, left, right } = config.area;
  const items = Array.isArray(countOrItems) ? countOrItems : null;
  const count = items ? items.length : countOrItems;
  const filled = Math.min(count, cols * rows);
  const rowSpecs = planRows(items ?? filled, grid, config);
  const usedRows = rowSpecs.length || 1;
  const effectiveRows = usedRows === 1 && rows >= 2 ? 2 : usedRows;
  const ch = (bottom - top) / effectiveRows;
  const shiftY = usedRows === 1 && effectiveRows === 2 ? ch / 2 : 0;
  const maxRowCols = Math.max(cols, ...rowSpecs.map((r) => r.count), 1);
  const baseCw = (right - left) / maxRowCols;

  const slots = [];
  for (let row = 0; row < rowSpecs.length; row += 1) {
    const { count: inRow, bundle } = rowSpecs[row];
    const rowCw = (right - left) / inRow;
    const step = inRow < maxRowCols ? Math.min(rowCw, baseCw * 1.24) : rowCw;
    const startX = left + ((right - left) - step * inRow) / 2;
    const rowStagger = bundle ? 0 : stagger;
    const rowImageH = bundle ? Math.max(0.46, imageH - 0.04) : imageH;
    const rowTop = top + shiftY + row * ch;

    for (let col = 0; col < inRow; col += 1) {
      const [dx, dy, r, ws] = config.jitter[slots.length % config.jitter.length];
      const w = Math.min(step, baseCw * 1.12) * imageW * ws;
      const clampedDy = bundle ? Math.max(-0.5, Math.min(0.5, dy)) : dy;
      const bundleOffset = bundle ? 2.4 : 0;
      const staggerShift = inRow > 1 ? (col % 2 ? 1 : -1) * rowStagger * ch / 2 : 0;
      slots.push({
        x: round(startX + col * step + (step - w) / 2 + dx),
        y: round(rowTop + bundleOffset + clampedDy + staggerShift),
        w: round(w),
        h: round(ch * rowImageH),
        r: bundle ? round(r * 0.5) : r,
        k: text,
        row,
        rowTop: round(rowTop),
        rowHeight: round(ch),
        bundle,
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

const BADGE_ICON = '<svg class="badge-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M8.8 1.4c.3 2-1.1 3.2-1.8 4.2-.6.8-.9 1.6-.6 2.5.4-.5 1.1-.7 1.6-.3.6.5.6 1.5.1 2.2-.8 1.2-2.7 1.4-3.7.2-.9-1.1-.8-2.9.2-4.2C6 4.1 8.4 3.4 8.8 1.4Zm.6 5.4c1.6 1.2 2.9 2.7 2.9 4.7A4.3 4.3 0 0 1 8 15.8a4.3 4.3 0 0 1-4.3-4.3c0-1.3.6-2.5 1.4-3.4-.3 1.2-.1 2.4.7 3.2.8.8 2.2.8 3 0 .8-.8.9-2.1.6-4.5Z" fill="currentColor"/></svg>';

function renderBundles(slots, config) {
  const groups = new Map();
  for (const slot of slots) {
    if (!slot.bundle) continue;
    const key = `${slot.row}:${slot.bundle}`;
    if (!groups.has(key)) groups.set(key, { title: slot.bundle, slots: [] });
    groups.get(key).slots.push(slot);
  }
  const { left, right } = config.area;
  return [...groups.values()].map(({ title, slots: list }) => {
    const minX = Math.max(left, Math.min(...list.map((s) => s.x)) - 2.6);
    const maxX = Math.min(right, Math.max(...list.map((s) => s.x + s.w)) + 2.6);
    const by = round(list[0].rowTop - 0.6);
    const bh = round(list[0].rowHeight - 1.2);
    const style = `--bx:${round(minX)};--by:${by};--bw:${round(maxX - minX)};--bh:${bh}`;
    return `<div class="bundle" style="${style}"><span class="bundle-title">${escapeHtml(title)}</span></div>`;
  }).join('');
}

function renderPiece(item, slot, ctx) {
  const { wishlist, strings, images } = ctx;
  // null in images means the CLI tried this image and failed: show the plate, not a broken link.
  const src = safeUrl(item.id in images ? images[item.id] : item.image_url, { allowDataImage: true });
  const href = safeUrl(item.url);
  const price = priceText(item, wishlist, strings);
  const store = item.store ?? (item.store_type === 'telegram' ? 'telegram' : null);
  const badge = item.badge
    ? `<span class="badge">${BADGE_ICON}<span>${escapeHtml(item.badge)}</span></span>`
    : '';
  const visual = src
    ? `<span class="media"><img src="${escapeHtml(src)}" alt="${escapeHtml(item.name)}">${badge}</span>`
    : `<span class="plate">${escapeHtml(strings.no_image)}</span>${badge}`;
  const note = item.note ? `<span class="note">${escapeHtml(item.note)}</span>` : '';
  const label = [
    `<span class="name">${escapeHtml(item.name)}</span>`,
    note,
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
    const slots = slotsFor(page.grid, config, page.items);
    const stars = (config.stars[page.grid] ?? [])
      .map(([x, y, s, r]) => `<span class="star" aria-hidden="true" style="--x:${x};--y:${y};--s:${s};--r:${r}deg">✦</span>`)
      .join('');
    const bundles = renderBundles(slots, config);
    const pieces = page.items.map((item, i) => renderPiece(item, slots[i], ctx)).join('');
    const pageNo = pages.length > 1 ? ` · ${index + 1}/${pages.length}` : '';
    return `<div class="sheet"><main class="card" data-grid="${page.grid}" aria-label="${escapeHtml(wishlist.title)}">`
      + `<h1 class="word" style="--fs:${titleSize(wishlist.title, config)}">${escapeHtml(wishlist.title)}</h1>`
      + `${stars}${bundles}${pieces}<p class="foot">${escapeHtml(foot + pageNo)}</p></main></div>`;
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
