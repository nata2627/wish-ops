// The poster for chats as a fill-in page. A chat cannot run the renderer, so the layout it
// would compute (CSS, slot positions for each number of items, stars) is written out here
// from the same theme; the chat only fills in text and links, and every chat gets one layout.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatPrice, pickGrid, slotsFor } from './render.mjs';
import { loadStrings, themeDir } from './load-theme.mjs';

const MAX_ITEMS = 16;
// Fonts come from Google Fonts by link: a chat answer cannot carry the font files.
const FONTS = 'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@1,700&family=Unbounded:wght@400;500;800&display=swap';
// A chat cannot measure letters, so the title size comes from its length: about one em
// per letter in Unbounded capitals, with room to spare for wide ones (checked in tests).
const TITLE_RULE = '.word{font-size:calc(min(13, 80 / var(--n, 8)) * 1cqw);}';

// Chats miscount letters (18 for a 24-letter title, 18.11) and give photo links that never
// answer (no error, so no plate). Where scripts run, the page fixes both by itself;
// LETTERS stays as the fallback for viewers without scripts.
const PAGE_SCRIPT = "document.querySelectorAll('.word').forEach((w)=>w.style.setProperty('--n',[...w.textContent.trim()].length));"
  + "setTimeout(()=>document.querySelectorAll('.frame img').forEach((i)=>{if(!i.complete||!i.naturalWidth)i.onerror();}),8000);";

function minify(css) {
  return css
    .split('\n').filter((line) => !line.startsWith('@font-face')).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s*\n\s*/g, '')
    .replace(/\s*([{};,>])\s*/g, '$1')
    .replace(/:\s+/g, ':');
}

// A tenth of a cqw is under a millimetre on the sheet; shorter numbers keep the prompt small.
const tenth = (n) => Math.round(n * 10) / 10;
export const slotStyle = (s) => `--x:${tenth(s.x)};--y:${tenth(s.y)};--w:${tenth(s.w)};--h:${tenth(s.h)};--r:${s.r}deg;--k:${s.k}`;

export function posterCss(theme = 'sage-collage') {
  return minify(readFileSync(join(themeDir(theme), 'theme.css'), 'utf8')) + TITLE_RULE;
}

export function slotTable(config) {
  return Array.from({ length: MAX_ITEMS }, (_, i) => {
    const count = i + 1;
    const grid = pickGrid(count, config);
    return { count, grid, slots: slotsFor(grid, config, count).slice(0, count).map(slotStyle) };
  });
}

export const starsHtml = (config, grid) => (config.stars[grid] ?? [])
  .map(([x, y, s, r]) => `<span class="star" style="--x:${x};--y:${y};--s:${s};--r:${r}deg">✦</span>`)
  .join('');

export function buildPosterTemplate(theme = 'sage-collage') {
  const config = JSON.parse(readFileSync(join(themeDir(theme), 'theme.json'), 'utf8'));
  const strings = loadStrings('en');
  const examples = (locale) => [[1450, 'RUB'], [70, 'USD'], [84, 'GBP'], [89.9, 'EUR']].map(([a, c]) => `"${formatPrice(a, c, locale)}"`).join(', ');
  const grids = [...new Set(slotTable(config).map((row) => row.grid))];
  return `# Poster template

The poster is this page, filled in. Copy it exactly and replace only the CAPITALIZED placeholders. The CSS, slot positions and stars are fixed so the poster looks the same in every chat: do not change or add CSS and do not invent another layout. Up to ${MAX_ITEMS} items on one poster; with more, make a second poster for the rest.

## Page

\`\`\`html
<!doctype html>
<html lang="LANG">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TITLE</title>
<link rel="stylesheet" href="${FONTS}">
<style>${posterCss(theme)}</style>
</head>
<body>
<div class="sheet"><main class="card">
<h1 class="word" style="--n:LETTERS">TITLE</h1>
STARS
ITEMS
<p class="foot">FOOTER</p>
</main></div>
<script>${PAGE_SCRIPT}</script>
</body>
</html>
\`\`\`

- LANG: \`ru\` or \`en\`, by the user's language.
- TITLE: the title the user gave, otherwise the word "Wishlist" in the user's language.
- LETTERS: the number of characters in TITLE, spaces included ("My wishlist" is 11).
- STARS: the star line for the grid of this poster (section "Stars").
- ITEMS: one item block per item, in the user's order, each with its SLOT from section "Slots".
- FOOTER: "${strings.foot} · ${strings.foot_prices.replace('{dates}', 'Nov 17, 2026')}" in the user's language, with the date the prices were checked.

## Item

\`\`\`html
<div class="piece" style="SLOT"><a class="piece-link" href="URL" target="_blank" rel="noopener"><span class="frame"><img src="PHOTO" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML='<span class=plate>NO_PHOTO</span>'"></span><span class="label"><span class="name">NAME</span><span class="price">PRICE</span><span class="store">STORE</span></span></a></div>
\`\`\`

- URL: the item page. PHOTO: the photo link from that page. NAME: short item name, at most 30 characters, so it fits two lines on the poster (the model, not the full shop title). STORE: the shop name.
- NO_PHOTO: "${strings.no_image}" in the user's language. Without a photo link, put \`<span class="plate">NO_PHOTO</span>\` in place of the whole \`<img>\`.
- PRICE as the poster writes it: ru ${examples('ru')}; en ${examples('en')}. A range is "${strings.price_from.replace('{price}', formatPrice(50, 'USD', 'en'))}", translated. Unknown price: leave out the whole price span.
- In text, write & < > " as \`&amp;\` \`&lt;\` \`&gt;\` \`&quot;\`.

## Slots

SLOT values for each item, in order, by the number of items on the poster.

\`\`\`
${slotTable(config).map((row) => `${row.count} item${row.count > 1 ? 's' : ''} (grid ${row.grid}): ${row.slots.join(' | ')}`).join('\n')}
\`\`\`

## Stars

\`\`\`
${grids.map((grid) => `grid ${grid}: ${starsHtml(config, grid)}`).join('\n')}
\`\`\`
`;
}
